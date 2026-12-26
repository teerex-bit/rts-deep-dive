// Display helper only. The server's session inspection is the authority for unlocking.
export function remainingPracticeSeconds(unlockAt,estimatedServerNow){
 const unlock=typeof unlockAt==='string'?Date.parse(unlockAt):NaN;
 if(!Number.isFinite(unlock)||!Number.isFinite(estimatedServerNow))return null;
 return Math.max(0,Math.ceil((unlock-estimatedServerNow)/1000));
}
export function formatPracticeCountdown(seconds){
 if(!Number.isSafeInteger(seconds)||seconds<0)return 'Unavailable';
 return [Math.floor(seconds/3600),Math.floor(seconds%3600/60),seconds%60].map(n=>String(n).padStart(2,'0')).join(':');
}
