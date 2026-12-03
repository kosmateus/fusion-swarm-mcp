/** Canonical redactDiagnostic without the unused backend URL/header context. */
export const redactReferenceDiagnostic = (value: unknown): string =>
  String(value)
    .replace(
      /^([ \t]*(?:authorization|proxy-authorization|x-api-key|api-key|cookie|set-cookie|mcp-session-id|access_token|refresh_token|client_secret|password|api_key|secret)[ \t]*[:=][ \t]*)(?:\r?\n)?[^\r\n]*(?:\r?\n[ \t]+[^\r\n]*)*/gim,
      (_match, prefix: string) => prefix + "[REDACTED]"
    )
    .replace(/https?:\/\/[^\s"'<>]+/gi, (url) =>
      url
        .replace(/(https?:\/\/)[^/]*@/i, "$1[REDACTED]@")
        .replace(
          /([?&#](?:access_token|refresh_token|token|api[_-]?key|key|secret|password|signature|sig|credential)=)[^&#]*/gi,
          "$1[REDACTED]"
        )
    )
    .replace(
      /((?:["']?)(?:authorization|proxy-authorization|x-api-key|api-key|cookie|set-cookie|mcp-session-id|access_token|refresh_token|client_secret|password|api_key|secret)["']?\s*[:=]\s*)("(?:\\.|[^"\\\r\n])*"?|'(?:\\.|[^'\\\r\n])*'?|[^\r\n,"'}]+)/gi,
      (_match, prefix: string, raw: string) =>
        prefix +
        (/^["'][^"'\r\n]+["']\s*:/.test(prefix) || raw.startsWith('"')
          ? '"[REDACTED]"'
          : raw.startsWith("'")
            ? "'[REDACTED]'"
            : "[REDACTED]")
    )
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9+/_=~-]+/gi, "$1 [REDACTED]");
