interface ApiRequest {
  method?: string;
}

interface ApiResponse {
  status: (code: number) => ApiResponse;
  json: (body: unknown) => void;
  setHeader: (name: string, value: string) => void;
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method !== 'POST' && req.method !== 'GET') {
    res.setHeader('Allow', 'GET, POST');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  // Automated follow-up, digest, and reminder emails are disabled.
  // Email sending in Bells Bingo is strictly opt-in / manual recovery only.
  res.status(200).json({
    ok: true,
    disabled: true,
    digestsSent: 0,
    remindersSent: 0,
    message: 'Automated follow-up emails are disabled.',
  });
}
