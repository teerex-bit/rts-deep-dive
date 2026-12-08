import { notFound, redirect } from 'next/navigation';
import { requireActor, AuthenticationRequiredError } from '../../server/auth/require-actor';
import ChatReview from './chat-review';
export const dynamic='force-dynamic';
export default async function Page(){
 if(process.env.VERCEL_ENV!=='preview')notFound();
 try{await requireActor();}catch(e){if(e instanceof AuthenticationRequiredError)redirect('/sign-in?next=%2Fwebsite-agent-review');throw e;}
 return <ChatReview/>;
}
