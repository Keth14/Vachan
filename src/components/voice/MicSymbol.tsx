import React from 'react';
export const MicSymbol:React.FC<{mode?:'mic'|'pause'|'sound'|'wait'}>=({mode='mic'})=><svg viewBox="0 0 48 48" className="vachan-mic-symbol" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
  {mode==='mic'?<><rect x="17" y="5" width="14" height="26" rx="7"/><path d="M11 22v3a13 13 0 0 0 26 0v-3M24 38v6M16 44h16"/></>:mode==='pause'?<><path d="M18 13v22M30 13v22"/><circle cx="24" cy="24" r="20" opacity=".35"/></>:mode==='sound'?<><path d="M6 20h7l10-8v24l-10-8H6zM30 17a10 10 0 0 1 0 14M35 11a18 18 0 0 1 0 26"/></>:<><circle cx="24" cy="24" r="17" opacity=".25"/><path d="M24 7a17 17 0 0 1 17 17"/></>}
</svg>;
