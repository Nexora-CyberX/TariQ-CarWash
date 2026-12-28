/** @file Customer-authorized M-PESA prompt and server-verified receipt view. */
(() => {
  const token=location.hash.slice(1), el=id=>document.getElementById(id), money=n=>'KES '+Number(n).toLocaleString('en-KE'); let busy=false;
  /** Submit an opaque access token in the JSON body, never in a URL query or referrer. */
  async function api(path,body={}) { const r=await fetch('/api/payments/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token,...body}),cache:'no-store'}); const value=await r.json().catch(()=>({})); if(!r.ok)throw Error(value.message||'Payment link unavailable or request rejected. Contact the business if needed.');return value; }
  /** Render only the provider-verified records supplied by the backend. */
  function render(data){
    el('payment-info').hidden=false;el('pay-ref').textContent='#'+data.bookingId;el('pay-status').textContent=data.bookingStatus.replaceAll('_',' ');el('pay-total').textContent=money(data.total);el('pay-paid').textContent=money(data.paid);el('pay-balance').textContent=money(data.balance);
    el('payment-mode').hidden=data.mode==='live';el('payment-mode').textContent='SANDBOX — test transactions only, not actual money.';
    const actions=el('pay-actions');actions.replaceChildren(); const active=data.attempts.some(a=>['pending','initiating','uncertain'].includes(a.status));
    const otherMode=data.attempts.some(a=>a.mode!==data.mode);
    if(!data.ready)el('payment-feedback').textContent='Online payment is not configured yet. Contact the business.';
    else if(active)el('payment-feedback').textContent='Payment awaiting verification. Do not start another prompt. Refresh after approving or cancelling on your phone.';
    else if(otherMode)el('payment-feedback').textContent='This booking belongs to another payment mode. Contact the business.';
    else if(!data.enabled)el('payment-feedback').textContent='This booking is not eligible for payment.';
    else if(!data.balance)el('payment-feedback').textContent='Full amount verified. Thank you.';
    else {el('payment-feedback').textContent='Choose an amount. The prompt will be sent to the mobile number used for booking.';
      const add=(text,choice)=>{const b=document.createElement('button');b.textContent=text;b.onclick=async()=>{if(busy)return;busy=true;b.disabled=true;try{const r=await api('start',{choice});el('payment-feedback').textContent=r.message;await refresh();}catch(e){el('payment-feedback').textContent=e.message;}finally{busy=false;b.disabled=false;}};actions.append(b);};
      if(!data.paid&&data.preference==='deposit')add('Pay deposit · '+money(Math.ceil(data.total*data.depositPercent/100)),'deposit');
      add((data.paid?'Pay remaining balance · ':'Pay full amount · ')+money(data.balance),data.paid?'balance':'full');
    }
    el('receipt-panel').hidden=!data.attempts.length;el('payment-receipts').replaceChildren(...data.attempts.map(a=>{const item=document.createElement('div');item.className='receipt-entry';const title=document.createElement('strong');title.textContent=money(a.amount)+' · '+(a.status==='succeeded'?'Verified '+(a.mode==='sandbox'?'sandbox test':'payment'):a.status);if(a.status==='succeeded')title.className='verified';const p=document.createElement('span');p.textContent=a.id+' · '+a.purpose+(a.verifiedAt?' · '+new Date(a.verifiedAt).toLocaleString('en-KE',{timeZone:'Africa/Nairobi'}):'');item.append(title,p);return item;}));
  }
  /** Refresh current balance by querying the server; no payment is initiated by polling. */
  async function refresh(){try{render(await api('status'));}catch(e){el('payment-feedback').textContent=e.message;}}
  el('refresh-payment').onclick=refresh;el('print-receipt').onclick=()=>window.print(); if(/^[a-f0-9]{64}$/.test(token)){refresh();setInterval(()=>{if(!busy&&!document.hidden)refresh();},15000);}else el('payment-feedback').textContent='Invalid payment link. Ask the business for a new one.';
})();
