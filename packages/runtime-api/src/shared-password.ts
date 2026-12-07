import {createHash,timingSafeEqual} from 'node:crypto';
import type {IncomingMessage} from 'node:http';

/**
 * One shared password for the whole application (no accounts, no roles).
 * Set CMENG_ACCESS_PASSWORD to turn it on. With CMENG_REQUIRE_ACCESS_PASSWORD=1
 * the application stays closed until the password is set. The browser asks for
 * it once and sends it with every request to the same address.
 */
export type AccessDecision='open'|'accepted'|'required'|'not_set';
export function sharedPasswordDecision(req:IncomingMessage,env:NodeJS.ProcessEnv=process.env):AccessDecision{
  const configured=env.CMENG_ACCESS_PASSWORD??'';
  if(!configured)return env.CMENG_REQUIRE_ACCESS_PASSWORD?.trim()==='1'?'not_set':'open';
  const match=/^Basic\s+([A-Za-z0-9+/=]+)\s*$/i.exec(String(req.headers.authorization??''));
  if(!match)return 'required';
  const decoded=Buffer.from(match[1]!,'base64').toString('utf8'),colon=decoded.indexOf(':');
  const supplied=colon>=0?decoded.slice(colon+1):decoded;
  const digest=(value:string)=>createHash('sha256').update(value,'utf8').digest();
  return timingSafeEqual(digest(supplied),digest(configured))?'accepted':'required';
}
/** Paths that carry their own credentials and never take the shared password. */
export function sharedPasswordExempt(pathname:string){
  return pathname==='/health'||pathname.startsWith('/external-ai')||pathname.startsWith('/.well-known/oauth-');
}
