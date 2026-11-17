import { redirect } from 'next/navigation';

// The root URL is the sign-in screen. The API status page that used to live
// here is still available, unlinked, at /status.
export default function HomePage() {
  redirect('/login');
}
