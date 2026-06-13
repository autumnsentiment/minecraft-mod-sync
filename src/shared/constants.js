export const PROTOCOL_VERSION = 1;
export const DEFAULT_SIGNAL_PORT = 24454;
export const SIGNAL_PATH = "/signal";
export const DEFAULT_CHUNK_SIZE = 256 * 1024;
export const IPV4_FALLBACK_DELAY_MS = 5000;
export const BACKUP_DIR_NAME = ".mod-sync-backup";

export const DEFAULT_ICE_SERVERS = [
  {
    urls: [
      "stun:stun.l.google.com:19302",
      "stun:global.stun.twilio.com:3478"
    ]
  }
];

export const CHECK_RESULT_LABELS = {
  missing: "缺失",
  version_mismatch: "版本不一致",
  hash_mismatch: "文件内容不一致",
  extra_local: "本地多余"
};
