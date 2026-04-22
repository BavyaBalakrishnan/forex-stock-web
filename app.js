// ============================================================
// Forex Stock Agent — Web App
// ============================================================

function safeEvalArithmetic(expr) {
  expr = String(expr).trim();
  const tokens = expr.match(/(\d+\.?\d*(?:e[+-]?\d+)?|[+\-*/()%]|\*\*)/gi);
  if (!tokens) throw new Error('Invalid expression');
  let pos = 0;
  function peek() { return tokens[pos]; }
  function consume() { return tokens[pos++]; }
  function parseExpr() {
    let left = parseTerm();
    while (peek() === '+' || peek() === '-') { const op = consume(); const right = parseTerm(); left = op === '+' ? left + right : left - right; }
    return left;
  }
  function parseTerm() {
    let left = parsePower();
    while ((peek() === '*' && tokens[pos + 1] !== '*') || peek() === '/' || peek() === '%') { const op = consume(); const right = parsePower(); if (op === '*') left *= right; else if (op === '/') left /= right; else left %= right; }
    return left;
  }
  function parsePower() {
    let base = parseUnary();
    if (peek() === '*' && tokens[pos + 1] === '*') { consume(); consume(); base = Math.pow(base, parsePower()); }
    return base;
  }
  function parseUnary() {
    if (peek() === '-') { consume(); return -parseAtom(); }
    if (peek() === '+') { consume(); return parseAtom(); }
    return parseAtom();
  }
  function parseAtom() {
    if (peek() === '(') { consume(); const val = parseExpr(); if (peek() === ')') consume(); return val; }
    const n = parseFloat(consume());
    if (isNaN(n)) throw new Error('Unexpected token');
    return n;
  }
  const result = parseExpr();
  return result;
}

class StockAgent {
  constructor() {
    this.geminiKey = '';
    this.eodhdKey = '';
    this.telegramToken = '';
    this.telegramChatId = '';
    this.isProcessing = false;
    this.maxIterations = 5;
    this.conversationHistory = [];
    this.corsProxy = 'https://corsproxy.io/?';  // Free CORS proxy for web app
    this.alerts = [];
    this.alertPollerInterval = null;
    this.POLL_INTERVAL = 5 * 60 * 1000; // 5 minutes

    this.tools = {
      get_stock_price: this.getStockPrice.bind(this),
      get_stock_history: this.getStockHistory.bind(this),
      get_stock_news: this.getStockNews.bind(this),
      get_market_sentiment: this.getMarketSentiment.bind(this),
      backtest_strategy: this.backtestStrategy.bind(this),
      export_to_excel: this.exportToExcel.bind(this),
      calculate: this.calculate.bind(this),
      send_telegram: this.sendTelegram.bind(this),
      set_price_alert: this.setPriceAlert.bind(this),
      get_alerts: this.getAlerts.bind(this),
      delete_alert: this.deleteAlert.bind(this),
    };

    this.loadSettings();
    this.loadAlerts();
    this.initEvents();
    this.startAlertPoller();
  }

  getSystemPrompt() {
    return `You are a Forex & Stock Market AI Agent that helps users with market research and alerts.

You have access to the following tools:

1. get_stock_price(symbol: str) -> str
   Fetch the latest stock price from EODHD API. Use US stock symbols.
   Examples: get_stock_price("AAPL"), get_stock_price("TSLA"), get_stock_price("MSFT")

2. get_stock_history(symbol: str, days: int) -> str
   Fetch historical daily price data for a US stock. Returns last N days of OHLCV data.
   Examples: get_stock_history("AAPL", 7), get_stock_history("TSLA", 30)

3. get_stock_news(symbol: str) -> str
   Fetch latest news articles for a US stock. Returns headlines, source, URL, and date.
   Examples: get_stock_news("AAPL"), get_stock_news("TSLA")

4. get_market_sentiment() -> str
   Get the current Fear & Greed Index for the overall market. Returns a score 0-100 and classification.
   No arguments needed. Example: get_market_sentiment()

5. calculate(expression: str) -> str
   Evaluate a mathematical expression.
   Examples: calculate("2**10"), calculate("Math.sqrt(144)")

6. backtest_strategy(symbol: str, days: int, strategy: str, short_window: int, long_window: int, rsi_period: int, oversold: int, overbought: int) -> str
   Backtest a trading strategy on historical data. Returns performance metrics.
   Strategies: "buy_and_hold", "sma_crossover", "rsi"

7. export_to_excel(data: str, filename: str) -> str
   Export JSON data to an Excel (.xlsx) file and download it.

8. send_telegram(message: str) -> str
   Send a message/alert to the user's Telegram.

9. set_price_alert(symbol: str, condition: str, target_price: float, message: str) -> str
   Set a persistent price alert that monitors in the background every 5 minutes.
   - condition: "above" or "below"
   - target_price: the price threshold
   - message: optional custom message for the Telegram alert
   Examples: set_price_alert("TSLA", "above", 300, "TSLA crossed $300!"), set_price_alert("AAPL", "below", 150, "AAPL dropped below $150")

10. get_alerts() -> str
    Get all active price alerts. No arguments needed.

11. delete_alert(alert_id: str) -> str
    Delete an active price alert by its ID.

You must respond in ONE of these two JSON formats:

If you need to use a tool:
{"tool_name": "<name>", "tool_arguments": {"<arg_name>": "<value>"}}

If you have the final answer:
{"answer": "<your final answer>"}

IMPORTANT RULES:
- Respond with ONLY the JSON. No other text. No markdown code fences.
- Use tools when you need real data or precise calculations.
- ALWAYS use the calculate tool for math — do NOT compute in your head.
- For stock queries, ALWAYS use get_stock_price to get real data.
- Use send_telegram when the user asks to be alerted or notified immediately.
- Use set_price_alert when the user wants to be alerted when a price reaches a certain level in the future. This monitors the price every 5 minutes in the background.
- Use get_alerts to show active alerts, and delete_alert to remove one.
- Use export_to_excel when the user asks to export/download/save to Excel. Pass the full JSON result from a previous tool call as the data argument.
- After receiving a tool result, either use another tool or provide your final answer.`;
  }

  // ── Agent Loop ──
  async runAgent(userQuery) {
    this.clearReasoning();
    this.showReasoning(true);
    this.setStatus('Thinking...');

    this.conversationHistory = [
      { role: 'system', content: this.getSystemPrompt() },
      { role: 'user', content: userQuery },
    ];

    for (let iteration = 0; iteration < this.maxIterations; iteration++) {
      this.addStep(`── Iteration ${iteration + 1} ──`, 'tool');

      try {
        const response = await this.callGemini();
        this.addStep(`LLM: ${response.substring(0, 100)}...`, 'result');
        const parsed = this.parseResponse(response);

        if (parsed.answer) {
          this.addStep('✅ Final answer ready', 'done');
          this.setStatus('Ready');
          return parsed.answer;
        }

        if (parsed.tool_name) {
          const toolName = parsed.tool_name;
          const toolArgs = parsed.tool_arguments || {};
          this.addStep(`🛠️ ${toolName}(${JSON.stringify(toolArgs)})`, 'tool');
          this.setStatus(`Running ${toolName}...`);

          if (!this.tools[toolName]) {
            const errMsg = JSON.stringify({ error: `Unknown tool: ${toolName}` });
            this.addStep(`❌ ${errMsg}`, 'error');
            this.conversationHistory.push({ role: 'assistant', content: response }, { role: 'tool', content: errMsg });
            continue;
          }

          const toolResult = await this.tools[toolName](toolArgs);
          this.addStep(`📊 ${toolResult.substring(0, 120)}`, 'result');
          this.conversationHistory.push({ role: 'assistant', content: response }, { role: 'tool', content: toolResult });
        }
      } catch (err) {
        this.addStep(`❌ ${err.message}`, 'error');
        this.setStatus('Error');
        throw err;
      }
    }
    throw new Error('Max iterations reached.');
  }

  // ── Gemini API ──
  async callGemini() {
    this.addStep('⏳ Waiting 10s (rate limit)...', 'tool');
    await new Promise(r => setTimeout(r, 10000));

    let prompt = '';
    for (const msg of this.conversationHistory) {
      if (msg.role === 'system') prompt += msg.content + '\n\n';
      else if (msg.role === 'user') prompt += `User: ${msg.content}\n\n`;
      else if (msg.role === 'assistant') prompt += `Assistant: ${msg.content}\n\n`;
      else if (msg.role === 'tool') prompt += `Tool Result: ${msg.content}\n\n`;
    }

    const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite-preview:generateContent?key=${this.geminiKey}`;
    const body = JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] });

    const res = await fetch(geminiUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });

    if (!res.ok) {
      if (res.status === 429 || res.status === 503) {
        for (let retry = 0; retry < 3; retry++) {
          const wait = (retry + 1) * 15;
          this.addStep(`⏳ Gemini ${res.status}, retrying in ${wait}s...`, 'tool');
          await new Promise(r => setTimeout(r, wait * 1000));
          const r2 = await fetch(geminiUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
          if (r2.ok) { const d = await r2.json(); if (d.candidates?.[0]?.content?.parts?.[0]?.text) return d.candidates[0].content.parts[0].text; }
        }
        throw new Error('Gemini rate limit exceeded. Wait a minute and try again.');
      }
      throw new Error(`Gemini API error: ${res.status}`);
    }
    const data = await res.json();
    if (!data.candidates?.[0]?.content?.parts?.[0]?.text) throw new Error('Empty Gemini response');
    return data.candidates[0].content.parts[0].text;
  }

  parseResponse(text) {
    text = text.trim();
    if (text.startsWith('```')) {
      const lines = text.split('\n'); lines.shift();
      if (lines[lines.length - 1]?.trim() === '```') lines.pop();
      text = lines.join('\n').trim();
      if (text.startsWith('json')) text = text.substring(4).trim();
    }
    try { return JSON.parse(text); } catch (_) {}
    const m = text.match(/\{.*\}/s);
    if (m) { try { return JSON.parse(m[0]); } catch (_) {} }
    return { answer: text };
  }

  // ── Tools ──
  async getStockPrice({ symbol }) {
    try {
      const sym = symbol.toUpperCase();
      let url = `${this.corsProxy}https://eodhd.com/api/real-time/${sym}.US?api_token=${this.eodhdKey}&fmt=json`;
      let res = await fetch(url);
      if (!res.ok) { url = `${this.corsProxy}https://eodhd.com/api/eod/${sym}.US?api_token=${this.eodhdKey}&fmt=json&order=d&limit=1`; res = await fetch(url); }
      if (!res.ok) throw new Error(`EODHD error: ${res.status}`);
      const data = await res.json();
      const d = Array.isArray(data) ? data[0] : data;
      return JSON.stringify({ symbol: sym, price: d.close, open: d.open, high: d.high, low: d.low, volume: d.volume, change: d.change || 'N/A', change_p: d.change_p || 'N/A' });
    } catch (e) { return JSON.stringify({ error: `Stock price fetch failed: ${e.message}` }); }
  }

  async getStockHistory({ symbol, days }) {
    try {
      const sym = symbol.toUpperCase(), numDays = parseInt(days) || 7;
      const res = await fetch(`${this.corsProxy}https://eodhd.com/api/eod/${sym}.US?api_token=${this.eodhdKey}&fmt=json&order=d&limit=${numDays}`);
      if (!res.ok) throw new Error(`EODHD error: ${res.status}`);
      const data = await res.json();
      return JSON.stringify({ symbol: sym, days: numDays, history: data.map(d => ({ date: d.date, open: d.open, high: d.high, low: d.low, close: d.close, volume: d.volume })) });
    } catch (e) { return JSON.stringify({ error: `Stock history fetch failed: ${e.message}` }); }
  }

  async getStockNews({ symbol }) {
    try {
      const sym = symbol.toUpperCase();
      const res = await fetch(`${this.corsProxy}https://news.google.com/rss/search?q=${sym}+stock&hl=en-US&gl=US&ceid=US:en`);
      if (!res.ok) throw new Error(`News error: ${res.status}`);
      const xml = new DOMParser().parseFromString(await res.text(), 'text/xml');
      const articles = Array.from(xml.querySelectorAll('item')).slice(0, 5).map(item => ({
        headline: item.querySelector('title')?.textContent || '',
        source: item.querySelector('source')?.textContent || '',
        link: item.querySelector('link')?.textContent || '',
        date: item.querySelector('pubDate')?.textContent?.split(' ').slice(0, 4).join(' ') || '',
      }));
      return articles.length ? JSON.stringify({ symbol: sym, articles }) : JSON.stringify({ symbol: sym, news: 'No recent news found.' });
    } catch (e) { return JSON.stringify({ error: `News fetch failed: ${e.message}` }); }
  }

  async getMarketSentiment() {
    try {
      const res = await fetch(`${this.corsProxy}https://api.alternative.me/fng/?limit=1`);
      if (!res.ok) throw new Error(`API error: ${res.status}`);
      const fng = (await res.json()).data?.[0];
      if (!fng) throw new Error('No data');
      return JSON.stringify({ score: fng.value, classification: fng.value_classification, description: `Fear & Greed Index: ${fng.value}/100 (${fng.value_classification})` });
    } catch (e) { return JSON.stringify({ error: `Sentiment fetch failed: ${e.message}` }); }
  }

  async backtestStrategy({ symbol, days, strategy, short_window, long_window, rsi_period, oversold, overbought }) {
    try {
      const sym = symbol.toUpperCase(), numDays = Math.min(parseInt(days) || 180, 365), strat = (strategy || 'buy_and_hold').toLowerCase();
      const res = await fetch(`${this.corsProxy}https://eodhd.com/api/eod/${sym}.US?api_token=${this.eodhdKey}&fmt=json&order=d&limit=${numDays}`);
      if (!res.ok) throw new Error(`EODHD error: ${res.status}`);
      const raw = await res.json();
      if (!raw || raw.length < 2) throw new Error('Insufficient data');
      const data = raw.reverse(), closes = data.map(d => d.close);
      let trades = [], position = false, entryPrice = 0;

      if (strat === 'buy_and_hold') {
        trades.push({ type: 'buy', price: closes[0], date: data[0].date });
        trades.push({ type: 'sell', price: closes[closes.length - 1], date: data[data.length - 1].date });
      } else if (strat === 'sma_crossover') {
        const sw = parseInt(short_window) || 10, lw = parseInt(long_window) || 50;
        if (closes.length < lw) throw new Error(`Need ${lw}+ days`);
        const sSMA = this._sma(closes, sw), lSMA = this._sma(closes, lw);
        for (let i = lw; i < closes.length; i++) {
          if (!position && sSMA[i - 1] <= lSMA[i - 1] && sSMA[i] > lSMA[i]) { position = true; entryPrice = closes[i]; trades.push({ type: 'buy', price: closes[i], date: data[i].date }); }
          else if (position && sSMA[i - 1] >= lSMA[i - 1] && sSMA[i] < lSMA[i]) { position = false; trades.push({ type: 'sell', price: closes[i], date: data[i].date, pnl: ((closes[i] - entryPrice) / entryPrice * 100).toFixed(2) + '%' }); }
        }
        if (position) trades.push({ type: 'sell', price: closes[closes.length - 1], date: data[data.length - 1].date, pnl: ((closes[closes.length - 1] - entryPrice) / entryPrice * 100).toFixed(2) + '%' });
      } else if (strat === 'rsi') {
        const period = parseInt(rsi_period) || 14, os = parseInt(oversold) || 30, ob = parseInt(overbought) || 70;
        if (closes.length < period + 1) throw new Error(`Need ${period + 1}+ days`);
        const rsi = this._rsi(closes, period);
        for (let i = period; i < closes.length; i++) {
          if (!position && rsi[i] < os) { position = true; entryPrice = closes[i]; trades.push({ type: 'buy', price: closes[i], date: data[i].date, rsi: rsi[i].toFixed(1) }); }
          else if (position && rsi[i] > ob) { position = false; trades.push({ type: 'sell', price: closes[i], date: data[i].date, rsi: rsi[i].toFixed(1), pnl: ((closes[i] - entryPrice) / entryPrice * 100).toFixed(2) + '%' }); }
        }
        if (position) trades.push({ type: 'sell', price: closes[closes.length - 1], date: data[data.length - 1].date, pnl: ((closes[closes.length - 1] - entryPrice) / entryPrice * 100).toFixed(2) + '%' });
      } else { throw new Error(`Unknown strategy: ${strat}`); }

      const bh = ((closes[closes.length - 1] - closes[0]) / closes[0] * 100).toFixed(2);
      const completed = [];
      for (let i = 0; i < trades.length - 1; i += 2) { if (trades[i].type === 'buy' && trades[i + 1]?.type === 'sell') completed.push((trades[i + 1].price - trades[i].price) / trades[i].price); }
      const wins = completed.filter(r => r > 0).length;
      const totalRet = completed.reduce((a, r) => a * (1 + r), 1) - 1;
      let peak = closes[0], maxDD = 0;
      for (const c of closes) { if (c > peak) peak = c; const dd = (peak - c) / peak; if (dd > maxDD) maxDD = dd; }

      return JSON.stringify({ symbol: sym, strategy: strat, days: numDays, total_return_pct: (totalRet * 100).toFixed(2), buy_and_hold_return_pct: bh, num_trades: completed.length, win_rate_pct: completed.length ? (wins / completed.length * 100).toFixed(1) : 'N/A', max_drawdown_pct: (maxDD * 100).toFixed(2), trades: trades.slice(0, 20) });
    } catch (e) { return JSON.stringify({ error: `Backtest failed: ${e.message}` }); }
  }

  _sma(c, w) { const s = new Array(c.length).fill(null); for (let i = w - 1; i < c.length; i++) { let sum = 0; for (let j = i - w + 1; j <= i; j++) sum += c[j]; s[i] = sum / w; } return s; }
  _rsi(c, p) { const r = new Array(c.length).fill(50), g = [], l = []; for (let i = 1; i < c.length; i++) { const d = c[i] - c[i-1]; g.push(d > 0 ? d : 0); l.push(d < 0 ? -d : 0); } let ag = g.slice(0, p).reduce((a, b) => a + b, 0) / p, al = l.slice(0, p).reduce((a, b) => a + b, 0) / p; r[p] = al === 0 ? 100 : 100 - 100 / (1 + ag / al); for (let i = p; i < g.length; i++) { ag = (ag * (p - 1) + g[i]) / p; al = (al * (p - 1) + l[i]) / p; r[i + 1] = al === 0 ? 100 : 100 - 100 / (1 + ag / al); } return r; }

  async exportToExcel({ data, filename }) {
    try {
      if (typeof XLSX === 'undefined') throw new Error('SheetJS not loaded');
      const name = (filename || 'export').replace(/[^a-zA-Z0-9_-]/g, '_');
      let parsed; try { parsed = typeof data === 'string' ? JSON.parse(data) : data; } catch (_) { throw new Error('Invalid JSON'); }
      const wb = XLSX.utils.book_new();
      const add = (ws, n) => { let s = n.replace(/[:\\/?*\[\]]/g, '').substring(0, 31), i = 1, f = s; while (wb.SheetNames.includes(f)) f = `${s}_${i++}`; XLSX.utils.book_append_sheet(wb, ws, f); };
      const summary = {}; for (const [k, v] of Object.entries(parsed)) { if (!Array.isArray(v)) summary[k] = v; }
      if (Object.keys(summary).length) add(XLSX.utils.json_to_sheet(Object.entries(summary).map(([k, v]) => ({ Field: k, Value: v }))), 'Summary');
      if (parsed.trades?.length) add(XLSX.utils.json_to_sheet(parsed.trades), 'Trade Log');
      if (parsed.history?.length) add(XLSX.utils.json_to_sheet(parsed.history), 'Price Data');
      if (parsed.articles?.length) add(XLSX.utils.json_to_sheet(parsed.articles), 'News');
      if (Array.isArray(parsed)) add(XLSX.utils.json_to_sheet(parsed), 'Data');
      if (!wb.SheetNames.length) add(XLSX.utils.json_to_sheet([parsed]), 'Data');
      const blob = new Blob([XLSX.write(wb, { bookType: 'xlsx', type: 'array' })], { type: 'application/octet-stream' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${name}.xlsx`; document.body.appendChild(a); a.click(); document.body.removeChild(a);
      return JSON.stringify({ status: 'downloaded', filename: `${name}.xlsx`, sheets: wb.SheetNames });
    } catch (e) { return JSON.stringify({ error: `Excel export failed: ${e.message}` }); }
  }

  async calculate({ expression }) {
    try {
      let expr = expression;
      const fns = { 'Math.exp': Math.exp, 'Math.sqrt': Math.sqrt, 'Math.log': Math.log, 'Math.abs': Math.abs, 'Math.floor': Math.floor, 'Math.ceil': Math.ceil, 'Math.round': Math.round, 'Math.sin': Math.sin, 'Math.cos': Math.cos };
      let loops = 50;
      while (loops-- > 0) { const m = expr.match(/(Math\.\w+)\(([^()]+)\)/); if (!m) break; const fn = fns[m[1]]; if (!fn) break; expr = expr.replace(m[0], String(fn(safeEvalArithmetic(m[2])))); }
      expr = expr.replace(/Math\.PI/g, String(Math.PI)).replace(/Math\.E/g, String(Math.E));
      return JSON.stringify({ expression, result: String(safeEvalArithmetic(expr)) });
    } catch (e) { return JSON.stringify({ error: `Calculation failed: ${e.message}` }); }
  }

  async sendTelegram({ message }) {
    try {
      if (!this.telegramToken || !this.telegramChatId) return JSON.stringify({ error: 'Telegram not configured. Set token & chat ID in settings.' });
      const res = await fetch(`https://api.telegram.org/bot${this.telegramToken}/sendMessage`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: this.telegramChatId, text: message }) });
      const data = await res.json();
      return data.ok ? JSON.stringify({ status: 'sent', message }) : JSON.stringify({ error: data.description || 'Send failed' });
    } catch (e) { return JSON.stringify({ error: `Telegram failed: ${e.message}` }); }
  }

  // ============================================================
  // Tool: set_price_alert — persistent background price monitoring
  // ============================================================
  async setPriceAlert({ symbol, condition, target_price, message }) {
    try {
      const sym = symbol.toUpperCase();
      const cond = (condition || '').toLowerCase();
      const target = parseFloat(target_price);
      if (!sym) return JSON.stringify({ error: 'Symbol is required' });
      if (cond !== 'above' && cond !== 'below') return JSON.stringify({ error: 'Condition must be "above" or "below"' });
      if (isNaN(target)) return JSON.stringify({ error: 'target_price must be a number' });
      if (!this.telegramToken || !this.telegramChatId) return JSON.stringify({ error: 'Telegram not configured. Set token & chat ID in settings to receive alerts.' });

      const alert = {
        id: Date.now().toString(36) + Math.random().toString(36).substr(2, 4),
        symbol: sym,
        condition: cond,
        target_price: target,
        message: message || `${sym} is now ${cond} $${target}`,
        created: new Date().toISOString(),
        triggered: false,
      };

      this.alerts.push(alert);
      this.saveAlerts();
      this.renderAlerts();

      return JSON.stringify({
        status: 'alert_set',
        id: alert.id,
        symbol: sym,
        condition: cond,
        target_price: target,
        message: alert.message,
        check_interval: '5 minutes',
        description: `Alert set: Will send Telegram when ${sym} goes ${cond} $${target}. Checking every 5 minutes.`,
      });
    } catch (e) { return JSON.stringify({ error: `Set alert failed: ${e.message}` }); }
  }

  async getAlerts() {
    const active = this.alerts.filter(a => !a.triggered);
    if (active.length === 0) return JSON.stringify({ alerts: [], message: 'No active alerts.' });
    return JSON.stringify({ alerts: active, count: active.length });
  }

  async deleteAlert({ alert_id }) {
    const idx = this.alerts.findIndex(a => a.id === alert_id);
    if (idx === -1) return JSON.stringify({ error: `Alert ${alert_id} not found. Use get_alerts to see active alerts.` });
    const removed = this.alerts.splice(idx, 1)[0];
    this.saveAlerts();
    this.renderAlerts();
    return JSON.stringify({ status: 'deleted', id: alert_id, symbol: removed.symbol, description: `Alert for ${removed.symbol} ${removed.condition} $${removed.target_price} deleted.` });
  }

  // ── Alert Storage ──
  loadAlerts() {
    try {
      this.alerts = JSON.parse(localStorage.getItem('fsa_alerts') || '[]');
    } catch (_) { this.alerts = []; }
    this.renderAlerts();
  }

  saveAlerts() {
    localStorage.setItem('fsa_alerts', JSON.stringify(this.alerts));
  }

  // ── Background Poller ──
  startAlertPoller() {
    // Run immediately on start, then every 5 minutes
    this.checkAlerts();
    this.alertPollerInterval = setInterval(() => this.checkAlerts(), this.POLL_INTERVAL);
  }

  async checkAlerts() {
    const active = this.alerts.filter(a => !a.triggered);
    if (active.length === 0 || !this.eodhdKey) return;

    for (const alert of active) {
      try {
        const url = `${this.corsProxy}https://eodhd.com/api/real-time/${alert.symbol}.US?api_token=${this.eodhdKey}&fmt=json`;
        const res = await fetch(url);
        if (!res.ok) continue;
        const data = await res.json();
        const price = parseFloat(data.close);
        if (isNaN(price)) continue;

        let triggered = false;
        if (alert.condition === 'above' && price >= alert.target_price) triggered = true;
        if (alert.condition === 'below' && price <= alert.target_price) triggered = true;

        if (triggered) {
          alert.triggered = true;
          alert.triggered_at = new Date().toISOString();
          alert.triggered_price = price;
          this.saveAlerts();
          this.renderAlerts();

          // Send Telegram notification
          const msg = `🚨 PRICE ALERT\n${alert.symbol} is now $${price} (${alert.condition} $${alert.target_price})\n\n${alert.message}`;
          if (this.telegramToken && this.telegramChatId) {
            await fetch(`https://api.telegram.org/bot${this.telegramToken}/sendMessage`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ chat_id: this.telegramChatId, text: msg }),
            });
          }

          // Show in chat
          this.addMessage(`🚨 <strong>Alert Triggered!</strong> ${alert.symbol} is at <strong>$${price}</strong> (${alert.condition} $${alert.target_price}). Telegram notification sent.`, 'assistant');
        }
      } catch (_) { /* skip failed checks silently */ }
    }
  }

  // ── Render Alerts in Sidebar ──
  renderAlerts() {
    const container = document.getElementById('alertsList');
    if (!container) return;
    const active = this.alerts.filter(a => !a.triggered);
    if (active.length === 0) {
      container.innerHTML = '<div class="no-alerts">No active alerts</div>';
      return;
    }
    container.innerHTML = active.map(a => `
      <div class="alert-item">
        <div class="alert-info">
          <span class="alert-symbol">${a.symbol}</span>
          <span class="alert-condition">${a.condition} $${a.target_price}</span>
        </div>
        <button class="alert-delete" data-id="${a.id}" title="Delete alert">✕</button>
      </div>
    `).join('');

    // Bind delete buttons
    container.querySelectorAll('.alert-delete').forEach(btn => {
      btn.addEventListener('click', () => {
        this.deleteAlert({ alert_id: btn.dataset.id });
        this.addMessage(`🗑️ Alert deleted.`, 'assistant');
      });
    });
  }

  // ── UI ──
  addMessage(text, role) {
    const c = document.getElementById('chatMessages');
    const div = document.createElement('div');
    div.className = `message ${role}`;
    if (role === 'user') {
      div.innerHTML = `<div class="msg-avatar">👤</div><div class="msg-body"><div class="msg-name">You</div><div class="msg-bubble">${this.escapeHtml(text)}</div></div>`;
    } else {
      div.innerHTML = `<div class="msg-avatar">🤖</div><div class="msg-body"><div class="msg-name">Forex Stock Agent</div><div class="msg-bubble">${text}</div></div>`;
    }
    c.appendChild(div);
    div.scrollIntoView({ behavior: 'smooth' });
  }

  escapeHtml(t) { return t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

  setStatus(text) {
    const el = document.getElementById('statusIndicator');
    const dot = el.querySelector('.status-dot');
    el.childNodes[el.childNodes.length - 1].textContent = ' ' + text;
    dot.style.background = text === 'Ready' ? '#10b981' : text === 'Error' ? '#ef4444' : '#f59e0b';
  }

  clearReasoning() { document.getElementById('reasoningSteps').innerHTML = ''; }
  showReasoning(show) { document.getElementById('reasoningBar').style.display = show ? 'flex' : 'none'; }
  addStep(text, type = '') {
    const div = document.createElement('div');
    div.className = `step ${type}`;
    div.innerHTML = `<b>${text}</b>`;
    document.getElementById('reasoningSteps').appendChild(div);
    div.scrollIntoView({ behavior: 'smooth' });
  }

  // ── Settings (localStorage for web) ──
  loadSettings() {
    this.geminiKey = localStorage.getItem('fsa_gemini') || '';
    this.eodhdKey = localStorage.getItem('fsa_eodhd') || '';
    this.telegramToken = localStorage.getItem('fsa_tg_token') || '';
    this.telegramChatId = localStorage.getItem('fsa_tg_chat') || '';
    if (this.geminiKey) document.getElementById('geminiKey').value = this.geminiKey;
    if (this.eodhdKey) document.getElementById('eodhdKey').value = this.eodhdKey;
    if (this.telegramToken) document.getElementById('telegramToken').value = this.telegramToken;
    if (this.telegramChatId) document.getElementById('telegramChatId').value = this.telegramChatId;
  }

  saveSettings() {
    this.geminiKey = document.getElementById('geminiKey').value.trim();
    this.eodhdKey = document.getElementById('eodhdKey').value.trim();
    this.telegramToken = document.getElementById('telegramToken').value.trim();
    this.telegramChatId = document.getElementById('telegramChatId').value.trim();
    localStorage.setItem('fsa_gemini', this.geminiKey);
    localStorage.setItem('fsa_eodhd', this.eodhdKey);
    localStorage.setItem('fsa_tg_token', this.telegramToken);
    localStorage.setItem('fsa_tg_chat', this.telegramChatId);
    document.getElementById('settingsModal').style.display = 'none';
    this.addMessage('✅ Settings saved successfully!', 'assistant');
  }

  // ── Events ──
  initEvents() {
    // Settings modal
    document.getElementById('openSettings').addEventListener('click', () => document.getElementById('settingsModal').style.display = 'flex');
    document.getElementById('closeSettings').addEventListener('click', () => document.getElementById('settingsModal').style.display = 'none');
    document.getElementById('closeSettings2').addEventListener('click', () => document.getElementById('settingsModal').style.display = 'none');
    document.getElementById('saveSettings').addEventListener('click', () => this.saveSettings());
    document.getElementById('settingsModal').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.style.display = 'none'; });

    // Reasoning toggle
    document.getElementById('reasoningToggle').addEventListener('click', () => {
      const body = document.getElementById('reasoningSteps');
      const arrow = document.getElementById('reasoningArrow');
      const hidden = body.style.display === 'none';
      body.style.display = hidden ? 'block' : 'none';
      arrow.classList.toggle('collapsed', !hidden);
    });

    // Quick actions
    document.querySelectorAll('.action-btn[data-query]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.getElementById('userInput').value = btn.dataset.query;
        this.send();
        // Close sidebar on mobile
        document.querySelector('.sidebar').classList.remove('open');
      });
    });

    // Mobile menu
    document.getElementById('menuToggle').addEventListener('click', () => {
      document.querySelector('.sidebar').classList.toggle('open');
    });

    // Send
    document.getElementById('sendBtn').addEventListener('click', () => this.send());
    document.getElementById('userInput').addEventListener('keypress', (e) => { if (e.key === 'Enter') this.send(); });
  }

  async send() {
    const input = document.getElementById('userInput');
    const msg = input.value.trim();
    if (!msg || this.isProcessing) return;
    if (!this.geminiKey) { this.addMessage('⚠️ Please set your Gemini API key in Settings.', 'assistant'); return; }

    this.isProcessing = true;
    document.getElementById('sendBtn').disabled = true;
    input.value = '';
    this.addMessage(msg, 'user');

    try {
      const answer = await this.runAgent(msg);
      this.addMessage(answer, 'assistant');
    } catch (err) {
      this.addMessage(`❌ Error: ${err.message}`, 'assistant');
    }

    this.isProcessing = false;
    document.getElementById('sendBtn').disabled = false;
    this.setStatus('Ready');
    input.focus();
  }
}

document.addEventListener('DOMContentLoaded', () => new StockAgent());
