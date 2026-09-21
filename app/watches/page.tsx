import Watches from './watches';
export default function Page() { return <Watches botUsername={process.env.TELEGRAM_BOT_USERNAME || ''} />; }
