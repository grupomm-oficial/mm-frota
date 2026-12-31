import {notFound} from "next/navigation";
import {headers} from "next/headers";
import {createHmac} from "node:crypto";
import {SupabaseFleetPreview} from "@/components/preview/SupabaseFleetPreview";

export const dynamic="force-dynamic";
export default async function SupabasePreviewPage({searchParams}:{searchParams:Promise<{perfil?:string}>}) {
  // No route is active in production, and the root Firebase provider must use
  // its demo emulator. Never sign tokens from real sessions or projects.
  if(process.env.NODE_ENV!=="development" || process.env.MM_FROTA_SUPABASE_PREVIEW!=="1" || process.env.NEXT_PUBLIC_MM_FROTA_EMULATOR!=="1")notFound();
  const host=(await headers()).get("host")??"";
  if(!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host))notFound();
  const secret=process.env.MM_FROTA_FIXTURE_JWT_SECRET;
  if(secret!=="fixture-only-ci-secret-never-use-in-production-2026")notFound();
  const uid=(await searchParams).perfil==="colaborador"?"firebase-user":"firebase-admin";
  const encode=(v:unknown)=>Buffer.from(JSON.stringify(v)).toString("base64url");
  // The server-only fixture token intentionally expires after 30 minutes.
  // eslint-disable-next-line react-hooks/purity
  const base=`${encode({alg:"HS256",typ:"JWT"})}.${encode({sub:uid,role:"authenticated",iss:"https://fixture.invalid",aud:"fixture",exp:Math.floor(Date.now()/1000)+1800})}`;
  const token=`${base}.${createHmac("sha256",secret).update(base).digest("base64url")}`;
  return <SupabaseFleetPreview key={uid} uid={uid} token={token}/>;
}
