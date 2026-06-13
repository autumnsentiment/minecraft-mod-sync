import { DEFAULT_SIGNAL_PORT, SIGNAL_PATH } from "./constants.js";

export function parseServerAddress(input, defaultPort = DEFAULT_SIGNAL_PORT) {
  const raw = String(input || "").trim();
  if (!raw) {
    throw new Error("请输入服务器地址");
  }

  const normalizedRaw = normalizeAddressInput(raw);
  const withProtocol = /^[a-z]+:\/\//i.test(normalizedRaw) ? normalizedRaw : `ws://${normalizedRaw}`;
  let url;
  try {
    url = new URL(withProtocol);
  } catch {
    throw new Error("服务器地址格式无效");
  }

  const protocol = url.protocol === "wss:" || url.protocol === "https:" ? "wss" : "ws";
  const host = url.hostname;
  const port = Number(url.port || defaultPort);

  if (!host) {
    throw new Error("服务器地址缺少主机名");
  }
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error("服务器端口无效");
  }

  const bracketedHost = host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
  return {
    host,
    port,
    signalUrl: `${protocol}://${bracketedHost}:${port}${SIGNAL_PATH}`
  };
}

function normalizeAddressInput(raw) {
  if (/^[a-z]+:\/\//i.test(raw)) {
    return raw;
  }
  if (raw.startsWith("[") || !looksLikeBareIpv6(raw)) {
    return raw;
  }
  return `[${raw}]`;
}

function looksLikeBareIpv6(value) {
  return value.includes(":") && value.split(":").length > 2 && !value.includes("/");
}
