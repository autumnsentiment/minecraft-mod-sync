import { PROTOCOL_VERSION } from "./constants.js";

export function makeMessage(type, payload = {}) {
  return {
    type,
    protocolVersion: PROTOCOL_VERSION,
    ...payload
  };
}

export function parseSignalMessage(raw) {
  let message;
  try {
    message = JSON.parse(String(raw));
  } catch {
    throw new Error("信令消息不是有效 JSON");
  }
  if (!message || typeof message.type !== "string") {
    throw new Error("信令消息缺少 type");
  }
  return message;
}

export function assertProtocolVersion(message) {
  if (message.protocolVersion !== PROTOCOL_VERSION) {
    throw new Error(`协议版本不兼容: ${message.protocolVersion}`);
  }
}
