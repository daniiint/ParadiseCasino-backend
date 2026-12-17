const express = require("express");
const cors = require("cors");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const app = express();
const PORT = process.env.PORT || 3000;
const DB_FILE = path.join(__dirname, "db.json");

app.use(cors());
app.use(express.json());

function loadDB() {
  if (!fs.existsSync(DB_FILE)) {
    fs.writeFileSync(DB_FILE, JSON.stringify({ users: {} }, null, 2));
  }
  return JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
}

function saveDB(data) {
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
}

function getOrCreateUser(db, userId, firstName = "Игрок") {
  const id = String(userId || "demo_user");
  if (!db.users[id]) {
    db.users[id] = {
      id,
      firstName,
      balance: 1000,
      totalBets: 0,
      totalWins: 0,
      history: [],
      processedTx: {}
    };
  } else if (firstName) {
    db.users[id].firstName = firstName;
  }
  if (!db.users[id].processedTx) {
    db.users[id].processedTx = {};
  }
  if (!Array.isArray(db.users[id].history)) {
    db.users[id].history = [];
  }
  return db.users[id];
}

function pushHistory(user, title, amount, kind) {
  user.history.unshift({
    title,
    amount,
    kind,
    time: new Date().toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })
  });
  user.history = user.history.slice(0, 30);
}

app.get("/", (req, res) => {
  res.json({ ok: true, service: "Paradise Casino Backend" });
});

app.post("/api/session", (req, res) => {
  const { userId, firstName } = req.body || {};
  const db = loadDB();
  const user = getOrCreateUser(db, userId, firstName);
  saveDB(db);
  res.json({ ok: true, user });
});

app.post("/api/deposit", (req, res) => {
  const { userId, firstName, amount, method } = req.body || {};
  const num = Number(amount);
  if (!num || num <= 0) {
    return res.status(400).json({ ok: false, error: "Неверная сумма" });
  }
  const db = loadDB();
  const user = getOrCreateUser(db, userId, firstName);
  user.balance = Number((user.balance + num).toFixed(2));
  pushHistory(user, `Пополнение (${method || "USDT"})`, `+${num.toFixed(2)}`, "neutral");
  saveDB(db);
  res.json({ ok: true, user });
});

app.post("/api/withdraw", (req, res) => {
  const { userId, firstName, amount, method, address } = req.body || {};
  const num = Number(amount);
  if (!num || num <= 0) {
    return res.status(400).json({ ok: false, error: "Неверная сумма" });
  }
  if (!address || !String(address).trim()) {
    return res.status(400).json({ ok: false, error: "Укажите реквизиты" });
  }
  const db = loadDB();
  const user = getOrCreateUser(db, userId, firstName);
  if (user.balance < num) {
    return res.status(400).json({ ok: false, error: "Недостаточно средств" });
  }
  user.balance = Number((user.balance - num).toFixed(2));
  pushHistory(user, `Вывод (${method || "USDT"})`, `-${num.toFixed(2)}`, "neutral");
  saveDB(db);
  res.json({ ok: true, user });
});

app.post("/api/bet/dice", (req, res) => {
  const { userId, firstName, bet, target } = req.body || {};
  const betNum = Number(bet);
  const targetNum = Number(target);
  if (!betNum || betNum <= 0 || !targetNum || targetNum < 5 || targetNum > 95) {
    return res.status(400).json({ ok: false, error: "Неверные параметры ставки" });
  }
  const db = loadDB();
  const user = getOrCreateUser(db, userId, firstName);
  if (user.balance < betNum) {
    return res.status(400).json({ ok: false, error: "Недостаточно средств" });
  }

  user.balance = Number((user.balance - betNum).toFixed(2));
  user.totalBets += 1;

  const roll = Number((Math.random() * 100).toFixed(2));
  const winChance = roll < targetNum;
  const mult = Number((98 / targetNum).toFixed(2));
  let payout = 0;

  if (winChance) {
    payout = Number((betNum * mult).toFixed(2));
    user.balance = Number((user.balance + payout).toFixed(2));
    user.totalWins += 1;
    pushHistory(user, `Кости (${mult.toFixed(2)}x)`, `+${payout.toFixed(2)}`, "win");
  } else {
    pushHistory(user, "Кости (проигрыш)", `-${betNum.toFixed(2)}`, "lose");
  }

  saveDB(db);

  res.json({
    ok: true,
    roll,
    won: winChance,
    mult,
    payout,
    user
  });
});

// --- ПРОВАЙДЕРЫ: ЗАПУСК СЕССИИ ---
app.post("/api/provider/launch", (req, res) => {
  const { userId, firstName, gameId, mode = "demo" } = req.body || {};
  if (!userId || !gameId) {
    return res.status(400).json({ ok: false, error: "Нужны userId и gameId" });
  }

  const db = loadDB();
  const user = getOrCreateUser(db, userId, firstName);
  saveDB(db);

  const sessionToken = crypto.randomBytes(16).toString("hex");

  // Когда подключишь реальный API провайдера/агрегатора,
  // добавь переменную PROVIDER_LAUNCH_URL в настройках Render
  const launchUrl = process.env.PROVIDER_LAUNCH_URL
    ? `${process.env.PROVIDER_LAUNCH_URL}?game=${encodeURIComponent(gameId)}&mode=${encodeURIComponent(mode)}&token=${sessionToken}`
    : null;

  res.json({
    ok: true,
    sessionToken,
    launchUrl,
    balance: Number(user.balance || 0),
    mode
  });
});

// --- ПРОВАЙДЕРЫ: БЕСШОВНЫЙ КОШЕЛЁК ---
app.post("/api/provider/wallet", (req, res) => {
  const { action, userId, amount = 0, transactionId, gameId = "slot" } = req.body || {};
  const sum = Number(amount);

  if (!userId || !action) {
    return res.status(400).json({ ok: false, error: "Некорректный запрос кошелька" });
  }

  const db = loadDB();
  const user = getOrCreateUser(db, userId);

  if (transactionId && user.processedTx[transactionId]) {
    return res.json({
      ok: true,
      duplicate: true,
      balance: Number(user.balance || 0),
      user
    });
  }

  if (action === "balance") {
    return res.json({ ok: true, balance: Number(user.balance || 0) });
  }

  if (!Number.isFinite(sum) || sum < 0) {
    return res.status(400).json({ ok: false, error: "Некорректная сумма" });
  }

  if (action === "bet") {
    if (user.balance < sum) {
      return res.status(400).json({ ok: false, error: "Недостаточно средств" });
    }
    user.balance = Number((user.balance - sum).toFixed(2));
    user.totalBets += 1;
    pushHistory(user, `Ставка • ${gameId}`, `-${sum.toFixed(2)}`, "lose");
  } else if (action === "win") {
    user.balance = Number((user.balance + sum).toFixed(2));
    user.totalWins += 1;
    pushHistory(user, `Выигрыш • ${gameId}`, `+${sum.toFixed(2)}`, "win");
  } else if (action === "refund") {
    user.balance = Number((user.balance + sum).toFixed(2));
    pushHistory(user, `Возврат • ${gameId}`, `+${sum.toFixed(2)}`, "win");
  } else {
    return res.status(400).json({ ok: false, error: "Неизвестное действие кошелька" });
  }

  if (transactionId) {
    user.processedTx[transactionId] = { action, amount: sum, at: Date.now() };
  }

  saveDB(db);
  res.json({ ok: true, balance: Number(user.balance || 0), user });
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
