// Compare only account metadata. Never store or output identities or hashes.
export function checkAuthDirectory(plan,accounts){
 if(!Array.isArray(accounts)||new Set(accounts.map(x=>x.uid)).size!==accounts.length)throw Error("AUTH_DIRECTORY_INVALID");
 const byUid=new Map(accounts.map(x=>[x.uid,x]));
 const normalized=x=>typeof x==="string"?x.trim().toLowerCase():null;
 const profiles=new Map(plan.rows.users.map(u=>[u.id,u]));
 let profilesMissingAuth=0,emailMismatch=0,activeButDisabled=0,legacyAliasMatched=0,legacyAliasUnresolved=0,loginIndexMismatch=0;
 for(const profile of plan.rows.users){
  const a=byUid.get(profile.id);
  if(!a){profilesMissingAuth++;continue;}
  if(profile.email&&normalized(profile.email)!==normalized(a.email))emailMismatch++;
  if(plan.rows.memberships.find(m=>m.user_id===profile.id)?.active&&a.disabled)activeButDisabled++;
 }
 for(const index of plan.rows.usernames){
  const a=byUid.get(index.user_id);
  if(!a||normalized(a.email)!==normalized(index.email))loginIndexMismatch++;
 }
 for(const index of plan.rows.legacy_login_indexes){
  const matches=accounts.filter(a=>normalized(a.email)===normalized(index.email)&&profiles.has(a.uid)&&(!index.source_user_id||index.source_user_id===a.uid));
  if(matches.length===1)legacyAliasMatched++;else legacyAliasUnresolved++;
 }
 return {sourceProfiles:profiles.size,authAccounts:accounts.length,profilesMissingAuth,emailMismatch,activeButDisabled,loginIndexMismatch,legacyAliasMatched,legacyAliasUnresolved,authWithoutProfile:accounts.filter(a=>!profiles.has(a.uid)).length,metadataReadOnly:true,passwordsTested:false};
}
