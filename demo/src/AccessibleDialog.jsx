import React,{useEffect,useRef} from 'react';

const FOCUSABLE='button:not([disabled]),[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

export default function AccessibleDialog({open,onClose,children,className='',labelledBy,describedBy,role='dialog',dialogRef:externalRef}){
 const innerRef=useRef(null),openerRef=useRef(null),wasOpen=useRef(false);
 const setRef=node=>{innerRef.current=node;if(externalRef){if(typeof externalRef==='function')externalRef(node);else externalRef.current=node;}};
 useEffect(()=>{
  const dialog=innerRef.current;if(!dialog)return;
  if(open&&!dialog.open){openerRef.current=document.activeElement;dialog.showModal();wasOpen.current=true;requestAnimationFrame(()=>{const target=dialog.querySelector('[autofocus]')||dialog.querySelector(FOCUSABLE)||dialog;target.focus();});}
  else if(!open&&dialog.open)dialog.close();
 },[open]);
 const close=()=>{if(innerRef.current?.open)innerRef.current.close();else onClose?.();};
 const restoreFocus=()=>{if(wasOpen.current){wasOpen.current=false;requestAnimationFrame(()=>{if(openerRef.current?.isConnected)openerRef.current.focus();});}onClose?.();};
 if(!open)return null;
 return <dialog ref={setRef} className={className} role={role} aria-modal="true" aria-labelledby={labelledBy} aria-describedby={describedBy} onCancel={event=>{event.preventDefault();close();}} onClose={restoreFocus}>{children}</dialog>;
}
