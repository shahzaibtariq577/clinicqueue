import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env';
import { errorHandler, notFound } from './middleware/errorHandler';
import routes from './routes';

export const app = express();

// Render (and most hosts) put a proxy in front of the app. Trust ONE proxy so the real visitor IP is used.
app.set('trust proxy', 1);

app.use(helmet());
app.use(cors({ origin: env.CLIENT_URL }));
// Billing accepts a payment screenshot, so it needs a bigger limit.
app.use('/api/billing', express.json({ limit: '1mb' }));
app.use(express.json({ limit: '100kb' }));

app.use('/api', routes);

app.use(notFound);
app.use(errorHandler);
