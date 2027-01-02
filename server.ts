import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import factCheckHandler from './api/fact-check.ts';
import sendCardHandler from './api/send-card.ts';
import sendLinksHandler from './api/send-links.ts';
import sendRejectionEmailHandler from './api/send-rejection-email.ts';
import sendSubmissionReminderHandler from './api/send-submission-reminder.ts';
import sendViceCaptainEmailHandler from './api/send-vice-captain-email.ts';
import dailyEmailsCronHandler from './api/cron/daily-emails.ts';
import bingoWatchCronHandler from './api/cron/bingo-watch.ts';

dotenv.config({ path: ['.env.local', '.env'] });

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const isProd = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err && typeof err === 'object' && 'type' in err && (err as { type?: string }).type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Invalid JSON body' });
      return;
    }
    next(err);
  });

  app.all('/api/fact-check', (req: Request, res: Response) => {
    void factCheckHandler(req, res);
  });

  app.all('/api/send-card', (req: Request, res: Response) => {
    void sendCardHandler(req, res);
  });

  app.all('/api/send-links', (req: Request, res: Response) => {
    void sendLinksHandler(req, res);
  });

  app.all('/api/send-rejection-email', (req: Request, res: Response) => {
    void sendRejectionEmailHandler(req, res);
  });

  app.all('/api/send-submission-reminder', (req: Request, res: Response) => {
    void sendSubmissionReminderHandler(req, res);
  });

  app.all('/api/send-vice-captain-email', (req: Request, res: Response) => {
    void sendViceCaptainEmailHandler(req, res);
  });

  app.all('/api/cron/daily-emails', (req: Request, res: Response) => {
    void dailyEmailsCronHandler(req, res);
  });

  app.all('/api/cron/bingo-watch', (req: Request, res: Response) => {
    void bingoWatchCronHandler(req, res);
  });

  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API route not found' });
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const indexHtml = path.join(distDir, 'index.html');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('App build not found.');
      }
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`Server listening on http://${HOST}:${PORT}`);
  });
}

void startServer();
