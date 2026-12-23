import { redirect } from 'next/navigation';
import { privateStoneDestination } from '../server/auth/private-pilot-destination';

export default function Page() {
  redirect(privateStoneDestination() ?? '/deep-dive');
}
