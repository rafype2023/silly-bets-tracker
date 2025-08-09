import 'dotenv/config';
import express from 'express';
import mongoose from 'mongoose';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { uid } from 'uid';

const app = express();
const PORT = process.env.PORT || 8080;
const ORIGIN = process.env.ORIGIN || 'http://localhost:' + PORT;
const INITIAL_CREDITS = parseInt(process.env.INITIAL_CREDITS || '100', 10);

app.use(morgan('dev'));
app.use(express.json());
app.use(cookieParser());
app.use(cors({
  origin: ORIGIN,
  credentials: true
}));
app.use(express.static('public'));

const jwtSecret = process.env.JWT_SECRET || 'dev_secret_change_me';

// --- DB ---
await mongoose.connect(process.env.MONGODB_URI, { autoIndex: true });

const userSchema = new mongoose.Schema({
  username: { type: String, unique: true, required: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true },
  credits: { type: Number, default: INITIAL_CREDITS },
  role: { type: String, enum: ['user','admin'], default: 'user' },
}, { timestamps: true });

const outcomeSchema = new mongoose.Schema({
  key: String,
  label: String
}, { _id: false });

const betSchema = new mongoose.Schema({
  title: String,
  description: String,
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  outcomes: [outcomeSchema],
  status: { type: String, enum: ['open','settled','cancelled'], default: 'open' },
  closesAt: Date,
  settledOutcomeKey: String,
}, { timestamps: true });

const wagerSchema = new mongoose.Schema({
  betId: { type: mongoose.Schema.Types.ObjectId, ref: 'Bet' },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  outcomeKey: String,
  amount: Number,
}, { timestamps: true });

const txnSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  type: { type: String, enum: ['credit','debit','payout','refund','adjustment'] },
  amount: Number,
  balanceAfter: Number,
  meta: Object,
}, { timestamps: true });
const User = mongoose.model('User', userSchema, 'bet_users');
const Bet = mongoose.model('Bet', betSchema);
const Wager = mongoose.model('Wager', wagerSchema);
const Txn = mongoose.model('Txn', txnSchema);

// --- Helpers ---
function signToken(user) {
  return jwt.sign({ sub: user._id, role: user.role, username: user.username }, jwtSecret, { expiresIn: '7d' });
}

function auth(required=true) {
  return (req,res,next)=>{
    const token = req.cookies['sb.jwt'] || (req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7) : null);
    if (!token) {
      if (required) return res.status(401).json({ error: 'Auth required' });
      req.user = null; return next();
    }
    try {
      const payload = jwt.verify(token, jwtSecret);
      req.user = payload;
      next();
    } catch (e) {
      if (required) return res.status(401).json({ error: 'Invalid token' });
      req.user = null; next();
    }
  };
}

function requireAdmin(req,res,next){
  if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Admin only' });
  next();
}

async function addTxn(userId, type, amount, meta={}){
  const user = await User.findById(userId);
  user.credits = Math.round((user.credits + amount) * 100) / 100;
  await user.save();
  const txn = await Txn.create({ userId, type, amount, balanceAfter: user.credits, meta });
  return txn;
}

// --- Routes ---

// Auth
app.post('/auth/login', async (req,res)=>{
  const { username, password } = req.body;
  const user = await User.findOne({ username: username.toLowerCase() });
  if (!user) return res.status(401).json({ error: 'Invalid credentials' });
  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) return res.status(401).json({ error: 'Invalid credentials' });
  const token = signToken(user);
  res.cookie('sb.jwt', token, { httpOnly: true, sameSite: 'lax', secure: false, maxAge: 7*24*3600*1000 });
  res.json({ message: 'ok', user: { id: user._id, username: user.username, credits: user.credits, role: user.role } });
});

app.post('/auth/logout', (req,res)=>{
  res.clearCookie('sb.jwt');
  res.json({ message: 'ok' });
});

app.get('/me', auth(false), async (req, res) => {
  try {
    if (!req.user) return res.json({ user: null });
    const user = await User.findById(req.user.sub);
    if (!user) {
      res.clearCookie('sb.jwt');           // cookie vieja/inválida
      return res.json({ user: null });
    }
    return res.json({
      user: { id: user._id, username: user.username, credits: user.credits, role: user.role }
    });
  } catch (e) {
    console.error('/me error:', e);
    return res.status(500).json({ error: 'internal' });
  }
});


// Admin: create user
app.post('/admin/create-user', auth(), requireAdmin, async (req,res)=>{
  const { username, password, role } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'username and password required' });
  const passwordHash = await bcrypt.hash(password, 10);
  try {
    const user = await User.create({ username: username.toLowerCase(), passwordHash, credits: INITIAL_CREDITS, role: role === 'admin' ? 'admin' : 'user' });
    await Txn.create({ userId: user._id, type: 'credit', amount: INITIAL_CREDITS, balanceAfter: INITIAL_CREDITS, meta: { reason: 'initial' } });
    res.json({ user: { id: user._id, username: user.username, credits: user.credits, role: user.role } });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Bets
app.post('/bets', auth(), async (req,res)=>{
  const { title, description, outcomes, closesAt } = req.body;
  if (!title || !outcomes || !Array.isArray(outcomes) || outcomes.length < 2) {
    return res.status(400).json({ error: 'title and at least two outcomes required' });
  }
  const normalized = outcomes.map(o=>({ key: o.key || uid(6), label: o.label || o.key }));
  const bet = await Bet.create({ title, description, createdBy: req.user.sub, outcomes: normalized, closesAt: closesAt ? new Date(closesAt) : null });
  res.json({ bet });
});

app.get('/bets', auth(false), async (req,res)=>{
  const { status } = req.query;
  const query = status ? { status } : {};
  const bets = await Bet.find(query).sort({ createdAt: -1 });
  res.json({ bets });
});

// Place a wager
app.post('/bets/:id/wagers', auth(), async (req,res)=>{
  const { amount, outcomeKey } = req.body;
  const bet = await Bet.findById(req.params.id);
  if (!bet) return res.status(404).json({ error: 'Bet not found' });
  if (bet.status !== 'open') return res.status(400).json({ error: 'Bet not open' });
  if (bet.closesAt && new Date(bet.closesAt) < new Date()) return res.status(400).json({ error: 'Bet closed' });
  const outcomeValid = bet.outcomes.some(o => o.key === outcomeKey);
  if (!outcomeValid) return res.status(400).json({ error: 'Invalid outcome' });
  if (amount <= 0) return res.status(400).json({ error: 'Amount must be > 0' });

  const user = await User.findById(req.user.sub);
  if (user.credits < amount) return res.status(400).json({ error: 'Insufficient credits' });

  await addTxn(user._id, 'debit', -amount, { betId: bet._id, outcomeKey });
  const wager = await Wager.create({ betId: bet._id, userId: user._id, amount, outcomeKey });
  res.json({ wager });
});

// Settle bet (admin)
app.post('/bets/:id/settle', auth(), requireAdmin, async (req,res)=>{
  const { winningOutcomeKey } = req.body;
  const bet = await Bet.findById(req.params.id);
  if (!bet) return res.status(404).json({ error: 'Bet not found' });
  if (bet.status !== 'open') return res.status(400).json({ error: 'Bet not open for settlement' });
  const outcomeValid = bet.outcomes.some(o => o.key === winningOutcomeKey);
  if (!outcomeValid) return res.status(400).json({ error: 'Invalid outcome' });

  const wagers = await Wager.find({ betId: bet._id });
  const totalPool = wagers.reduce((s,w)=>s+w.amount, 0);
  const winners = wagers.filter(w=>w.outcomeKey === winningOutcomeKey);
  const losers = wagers.filter(w=>w.outcomeKey !== winningOutcomeKey);
  const totalWinningStake = winners.reduce((s,w)=>s+w.amount, 0);

  if (winners.length === 0) {
    // No winners -> refund everyone
    for (const w of wagers) {
      await addTxn(w.userId, 'refund', w.amount, { betId: bet._id });
    }
  } else {
    const payoutPool = totalPool; // no house cut
    for (const w of winners) {
      const share = w.amount / totalWinningStake;
      const payout = Math.round((payoutPool * share) * 100) / 100;
      await addTxn(w.userId, 'payout', payout, { betId: bet._id, winningOutcomeKey });
    }
  }

  bet.status = 'settled';
  bet.settledOutcomeKey = winningOutcomeKey;
  await bet.save();

  res.json({ betId: bet._id, settledOutcomeKey: winningOutcomeKey, totalPool, winners: winners.length });
});

// User ledger
app.get('/users/:id/ledger', auth(), async (req,res)=>{
  if (req.user.sub !== req.params.id && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Forbidden' });
  }
  const txns = await Txn.find({ userId: req.params.id }).sort({ createdAt: -1 });
  res.json({ txns });
});

// Health
app.get('/health', (_,res)=> res.json({ ok: true }));

app.listen(PORT, ()=>{
  console.log('Server listening on', PORT);
});
