# 📊 Forex Stock Agent — AI Market Intelligence

An AI-powered market research assistant that uses **agentic AI architecture** to autonomously research stocks, backtest strategies, set scheduled price alerts, export data, and send notifications — all running in the browser.

![Built with](https://img.shields.io/badge/Built%20with-Vanilla%20JS-yellow)
![AI](https://img.shields.io/badge/AI-Gemini%202.0-blue)
![Tools](https://img.shields.io/badge/Tools-11%20AI%20Tools-orange)
![License](https://img.shields.io/badge/License-MIT-green)

## 🚀 Live Demo

1. Clone the repo
2. Open `index.html` in a browser (or run `python3 -m http.server 8080`)
3. Set your API keys in Settings
4. Start chatting!

## ✨ Features

| Tool | Description |
|------|-------------|
| 📈 **Stock Prices** | Real-time US stock prices via EODHD API |
| 📊 **Historical Data** | OHLCV data for any number of days |
| 📰 **Market News** | Latest headlines from Google News RSS |
| 🧭 **Sentiment** | Fear & Greed Index (0–100) |
| 🧪 **Backtesting** | SMA Crossover, RSI, Buy & Hold strategies |
| 📥 **Excel Export** | Multi-sheet .xlsx download via SheetJS |
| 🔢 **Calculator** | CSP-safe math evaluator |
| 📲 **Telegram Alerts** | Send messages via Telegram Bot API |
| 🔔 **Scheduled Price Alerts** | Background monitoring every 5 min with auto Telegram notification |
| 📋 **Alert Management** | View and delete active alerts |

## 🧠 Agentic Architecture

This app implements the **ReAct (Reason + Act)** pattern:

```
User Query → LLM → [Tool Call → Result → LLM]* → Final Answer
```

1. A **system prompt** gives Gemini access to 11 tools
2. The **agent loop** sends the full conversation history each iteration
3. The LLM responds with either a **tool call** (JSON) or a **final answer**
4. Tool results feed back into the conversation for the next iteration
5. Loops up to 5 times, enabling complex multi-step reasoning

The LLM autonomously decides:
- **Which** tools to call
- **In what order** to chain them
- **What logic** to apply (e.g., "send alert only if sentiment is fearful")

## 🛠️ Tech Stack

- **Frontend**: Vanilla HTML/CSS/JS — no frameworks
- **AI Model**: Google Gemini 2.0 Flash Lite
- **Stock Data**: [EODHD API](https://eodhd.com)
- **News**: Google News RSS
- **Sentiment**: [Alternative.me Fear & Greed API](https://alternative.me/crypto/fear-and-greed-index/)
- **Excel**: [SheetJS](https://sheetjs.com) (loaded via CDN)
- **Alerts**: Telegram Bot API
- **CORS**: [corsproxy.io](https://corsproxy.io) (for web app API calls)

## 📁 Project Structure

```
forex-stock-web/
├── index.html    # Main page — sidebar, chat, settings modal
├── style.css     # Dark theme with responsive design
├── app.js        # Agent logic, all 8 tools, UI handling
└── .gitignore
```

## ⚙️ API Keys Required

| Key | Where to get it | Required |
|-----|----------------|----------|
| **Gemini API Key** | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) | ✅ Yes |
| **EODHD API Key** | [eodhd.com](https://eodhd.com) | ✅ Yes |
| **Telegram Bot Token** | [@BotFather](https://t.me/BotFather) | Optional |
| **Telegram Chat ID** | [@userinfobot](https://t.me/userinfobot) | Optional |

Keys are stored in `localStorage` and never leave your browser.

## 💡 Example Prompts

```
What's the current price of AAPL?
Show me TSLA price history for the last 7 days and tell me the trend
What is the current market sentiment? Is it a good time to buy?
Get the latest news for AAPL and summarize the sentiment
Backtest SMA crossover on AAPL for 365 days with short window 10 and long window 50, then export to Excel
Get TSLA news, check its price, check market sentiment, and if there's fear, send me a Telegram alert
Alert me when AAPL goes above 250
Show my active alerts
```


## 📄 License

MIT
