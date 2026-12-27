import type * as oauth from 'oauth4webapi';

export function validIdentity(claims: oauth.IDToken, issuer: string, clientId: string): boolean {
  if (
    !claims ||
    claims.iss !== issuer ||
    typeof claims.sub !== 'string' ||
    !claims.sub ||
    typeof claims.iat !== 'number' ||
    !Number.isFinite(claims.iat) ||
    claims.iat > Date.now() / 1000 + 60 ||
    (claims.azp !== undefined && claims.azp !== clientId) ||
    (claims.nonce !== undefined && (typeof claims.nonce !== 'string' || !claims.nonce)) ||
    (claims.auth_time !== undefined &&
      (typeof claims.auth_time !== 'number' || !Number.isFinite(claims.auth_time)))
  ) {
    return false;
  }
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  return (
    audience.length > 0 &&
    audience.every((value) => typeof value === 'string' && value.length > 0) &&
    audience.includes(clientId) &&
    (audience.length === 1 || claims.azp === clientId)
  );
}

export function sameAudience(left: string | string[], right: string | string[]): boolean {
  const a = new Set(Array.isArray(left) ? left : [left]);
  const b = new Set(Array.isArray(right) ? right : [right]);
  return a.size === b.size && [...a].every((audience) => b.has(audience));
}
