const express = require("express");
const cors = require("cors");
const fs = require("fs");
const path = require("path");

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
      history: []
    };
  } else if (firstName) {
    db.users[id].firstName = firstName;
  }
  return db.users[id];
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
  user.history.unshift({
    title: `Пополнение (${method || "USDT"})`,
    amount: `+${num.toFixed(2)}`,
    kind: "neutral",
    time: new Date().toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })
  });
  user.history = user.history.slice(0, 30);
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
  user.history.unshift({
    title: `Вывод (${method || "USDT"})`,
    amount: `-${num.toFixed(2)}`,
    kind: "neutral",
    time: new Date().toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })
  });
  user.history = user.history.slice(0, 30);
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
    user.history.unshift({
      title: `Кости (${mult.toFixed(2)}x)`,
      amount: `+${payout.toFixed(2)}`,
      kind: "win",
      time: new Date().toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })
    });
  } else {
    user.history.unshift({
      title: "Кости (проигрыш)",
      amount: `-${betNum.toFixed(2)}`,
      kind: "lose",
      time: new Date().toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })
    });
  }

  user.history = user.history.slice(0, 30);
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

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
