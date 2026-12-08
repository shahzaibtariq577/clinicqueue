import mongoose from 'mongoose';
import { env } from './env';

export async function connectDb(): Promise<void> {
  await mongoose.connect(env.MONGO_URI);
  console.log('MongoDB connected');
}
