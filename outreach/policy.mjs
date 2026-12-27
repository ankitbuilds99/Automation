// Mail provider compatibility is a deliberate precondition, not a deliverability workaround.
export function sendingPolicy(c){
 if(c.mailProvider==='smtp'&&[c.smtpHost,c.imapHost].some(x=>/(^|\.)zoho\.(com|in|eu|com\.au|jp|ca|sa|com\.cn)$/i.test(String(x||'').replace(/\.$/,''))))return {allowed:false,reason:'Regular Zoho Mail does not permit automated outreach. Use draft-only mode.'};
 if(c.policyRequired&&(!c.providerApproved||!c.providerPolicyUrl||!c.providerPolicyReviewedAt))return {allowed:false,reason:'Document provider permission and review date before any automated send.'};
 if(c.policyRequired){
  let url;try{url=new URL(c.providerPolicyUrl)}catch{return {allowed:false,reason:'Invalid provider policy URL'};}
  const reviewed=Date.parse(c.providerPolicyReviewedAt);
  if(url.protocol!=='https:'||url.username||url.password||!Number.isFinite(reviewed)||reviewed>Date.now()||Date.now()-reviewed>90*86400000)return {allowed:false,reason:'Provider policy review must be current (90 days) and use HTTPS.'};
 }
 return {allowed:true,reason:'Configured policy review; recipient permission still required.'};
}
