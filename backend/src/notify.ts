import { SNSClient, PublishCommand } from '@aws-sdk/client-sns';
export type Publisher = (topicArn: string, subject: string, message: string) => Promise<void>;
const sns = () => new SNSClient({});
export const snsPublisher: Publisher = async (arn, subject, message) => { await sns().send(new PublishCommand({ TopicArn: arn, Subject: subject.slice(0, 100), Message: message })); };
/** Best-effort: a failed notification is logged and never fails the business operation. Returns whether it was sent. */
export async function notify(subject: string, message: string, publish: Publisher = snsPublisher, topic = process.env.SNS_TOPIC_ARN): Promise<boolean> {
  if (!topic) return false;
  try { await publish(topic, subject, message); return true; }
  catch (e: any) { console.log(JSON.stringify({ level: 'warn', msg: 'notification_failed', err: e?.message })); return false; }
}
