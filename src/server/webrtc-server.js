import { IPV4_FALLBACK_DELAY_MS } from "../shared/constants.js";
import { makeMessage } from "../shared/protocol.js";
import { sendTransferFiles } from "./file-transfer.js";

export async function createServerPeer({ offer, iceServers, sendSignal, findFile, log }) {
  const { RTCPeerConnection } = await import("werift");
  const pc = new RTCPeerConnection({ iceServers: normalizeWeriftIceServers(iceServers) });
  const pendingIpv4Candidates = [];
  let ipv4FallbackTimer = null;

  const flushIpv4Candidates = () => {
    if (ipv4FallbackTimer) {
      clearTimeout(ipv4FallbackTimer);
      ipv4FallbackTimer = null;
    }
    for (const candidate of pendingIpv4Candidates.splice(0)) {
      sendSignal(makeMessage("ice_candidate", { candidate }));
    }
  };

  const scheduleIpv4Fallback = () => {
    if (!ipv4FallbackTimer) {
      ipv4FallbackTimer = setTimeout(flushIpv4Candidates, IPV4_FALLBACK_DELAY_MS);
    }
  };

  subscribeEvent(pc.onIceCandidate ?? pc.icecandidate, candidate => {
    const payload = candidate?.toJSON?.() ?? candidate;
    if (!payload) {
      flushIpv4Candidates();
      return;
    }
    if (isIpv4Candidate(payload.candidate)) {
      pendingIpv4Candidates.push(payload);
      scheduleIpv4Fallback();
      return;
    }
    sendSignal(makeMessage("ice_candidate", { candidate: payload }));
  });
  pc.onicecandidate = event => {
    const candidate = event?.candidate ?? event;
    const payload = candidate?.toJSON?.() ?? candidate;
    if (!payload) {
      flushIpv4Candidates();
      return;
    }
    if (isIpv4Candidate(payload.candidate)) {
      pendingIpv4Candidates.push(payload);
      scheduleIpv4Fallback();
      return;
    }
    sendSignal(makeMessage("ice_candidate", { candidate: payload }));
  };

  pc.oniceconnectionstatechange = () => {
    if (pc.iceConnectionState === "connected" || pc.iceConnectionState === "completed" || pc.iceConnectionState === "failed") {
      flushIpv4Candidates();
    }
  };

  subscribeEvent(pc.onDataChannel ?? pc.datachannel, channel => {
    bindDataChannel(channel, { findFile, log });
  });
  pc.ondatachannel = event => {
    bindDataChannel(event?.channel ?? event, { findFile, log });
  };

  await pc.setRemoteDescription(offer);
  const answer = await pc.createAnswer();
  await pc.setLocalDescription(answer);

  return {
    pc,
    answer: pc.localDescription || answer,
    async addIceCandidate(candidate) {
      if (candidate) {
        await pc.addIceCandidate(candidate);
      }
    },
    close() {
      flushIpv4Candidates();
      pc.close?.();
    }
  };
}

function bindDataChannel(channel, { findFile, log }) {
  let transferController = null;
  const onMessage = async raw => {
    const data = raw?.data ?? raw;
    if (typeof data !== "string") {
      return;
    }

    let message;
    try {
      message = JSON.parse(data);
    } catch {
      channel.send(JSON.stringify(makeMessage("error", { message: "DataChannel JSON 无效" })));
      return;
    }

    if (message.type !== "transfer_request") {
      return;
    }

    transferController?.abort();
    transferController = new AbortController();
    await sendTransferFiles({
      files: message.files || [],
      findFile,
      sendJson: (type, payload = {}) => channel.send(JSON.stringify(makeMessage(type, payload))),
      sendBinary: chunk => channel.send(chunk),
      getBufferedAmount: () => channel.bufferedAmount,
      signal: transferController.signal,
      log
    });
    transferController = null;
  };

  subscribeEvent(channel.onMessage ?? channel.message, onMessage);
  channel.onmessage = onMessage;
  subscribeEvent(channel.onClose ?? channel.close, () => {
    transferController?.abort();
  }, "close");
  channel.onclose = () => {
    transferController?.abort();
  };
}

function subscribeEvent(eventLike, handler, domEventName = "message") {
  if (!eventLike) {
    return;
  }
  if (typeof eventLike.subscribe === "function") {
    eventLike.subscribe(handler);
    return;
  }
  if (typeof eventLike.addEventListener === "function") {
    eventLike.addEventListener(domEventName, handler);
  }
}

function normalizeWeriftIceServers(iceServers = []) {
  return iceServers.flatMap(server => {
    const urls = Array.isArray(server.urls) ? server.urls : [server.urls];
    return urls.filter(Boolean).map(url => ({
      urls: url,
      username: server.username,
      credential: server.credential
    }));
  });
}

function isIpv4Candidate(candidateLine) {
  return /\b(?:\d{1,3}\.){3}\d{1,3}\b/.test(candidateLine || "");
}
