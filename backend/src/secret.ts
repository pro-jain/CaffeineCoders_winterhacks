import { SSMClient, GetParameterCommand } from '@aws-sdk/client-ssm';
let cached: string | undefined;
/** Production: reads a SecureString from SSM Parameter Store (QR_SECRET_PARAM). Local dev/tests only: QR_SECRET env. */
export async function getQrSecret(): Promise<string> {
  if (cached) return cached;
  if (process.env.QR_SECRET_PARAM) {
    const r = await new SSMClient({}).send(new GetParameterCommand({ Name: process.env.QR_SECRET_PARAM, WithDecryption: true }));
    cached = r.Parameter?.Value;
  } else cached = process.env.QR_SECRET;
  if (!cached) throw new Error('QR secret is not configured');
  return cached;
}
