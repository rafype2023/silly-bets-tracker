import 'dotenv/config';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

const MONGODB_URI = process.env.MONGODB_URI;
const ADMIN_USER = process.env.ADMIN_USER || 'admin';
const ADMIN_PASS = process.env.ADMIN_PASS || 'admin123';
const INITIAL_CREDITS = parseInt(process.env.INITIAL_CREDITS || '100', 10);

const userSchema = new mongoose.Schema({
  username: { type: String, unique: true, required: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true },
  credits: { type: Number, default: INITIAL_CREDITS },
  role: { type: String, enum: ['user','admin'], default: 'user' },
});
const txnSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  type: String, amount: Number, balanceAfter: Number, meta: Object
});
const User = mongoose.model('User', userSchema, 'bet_users');
const Txn = mongoose.model('Txn', txnSchema);

await mongoose.connect(MONGODB_URI);

const exists = await User.findOne({ username: ADMIN_USER.toLowerCase() });
if (exists) {
  console.log('Admin already exists:', exists.username);
  process.exit(0);
}
const passwordHash = await bcrypt.hash(ADMIN_PASS, 10);
const u = await User.create({ username: ADMIN_USER.toLowerCase(), passwordHash, role: 'admin', credits: INITIAL_CREDITS });
await Txn.create({ userId: u._id, type: 'credit', amount: INITIAL_CREDITS, balanceAfter: INITIAL_CREDITS, meta: { reason: 'initial' } });
console.log('Seeded admin', u.username);
process.exit(0);
