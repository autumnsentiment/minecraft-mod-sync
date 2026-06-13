import { createReadStream } from "node:fs";
import { DEFAULT_CHUNK_SIZE } from "../shared/constants.js";
import { addAbortListener, isAbortError, throwIfAborted } from "../shared/cancel.js";

export async function sendTransferFiles({ files = [], findFile, sendJson, sendBinary, getBufferedAmount = () => 0, signal, log }) {
  try {
    for (const item of files) {
      throwIfAborted(signal);
      const file = await findFile(item);
      if (!file) {
        sendJson("error", { message: `服务端找不到文件: ${item.fileName}` });
        continue;
      }
      await sendFile({ item: file, sendJson, sendBinary, getBufferedAmount, signal });
    }
    throwIfAborted(signal);
    sendJson("transfer_done");
  } catch (error) {
    if (signal?.aborted || isAbortError(error)) {
      sendJson("transfer_cancelled", { message: error.message });
      return;
    }
    log?.error?.(error);
    sendJson("error", { message: error.message });
  }
}

async function sendFile({ item, sendJson, sendBinary, getBufferedAmount, signal }) {
  throwIfAborted(signal);
  sendJson("file_start", {
    fileName: item.fileName,
    sha256: item.sha256,
    size: item.size,
    chunkSize: DEFAULT_CHUNK_SIZE
  });

  let offset = 0;
  let chunkIndex = 0;
  const stream = createReadStream(item.filePath, { highWaterMark: DEFAULT_CHUNK_SIZE });
  const removeAbortListener = addAbortListener(signal, () => {
    stream.destroy();
  });

  try {
    for await (const chunk of stream) {
      throwIfAborted(signal);
      await waitForBufferedAmount(getBufferedAmount, signal);
      throwIfAborted(signal);
      sendJson("file_chunk", {
        fileName: item.fileName,
        sha256: item.sha256,
        offset,
        chunkIndex,
        size: chunk.length
      });
      sendBinary(chunk);
      offset += chunk.length;
      chunkIndex += 1;
    }
  } finally {
    removeAbortListener();
  }

  throwIfAborted(signal);
  sendJson("file_end", {
    fileName: item.fileName,
    sha256: item.sha256,
    offset,
    chunkIndex
  });
}

async function waitForBufferedAmount(getBufferedAmount, signal) {
  while (Number(getBufferedAmount() || 0) > DEFAULT_CHUNK_SIZE * 8) {
    throwIfAborted(signal);
    await abortableDelay(25, signal);
  }
}

function abortableDelay(ms, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      removeAbortListener();
      resolve();
    }, ms);
    const removeAbortListener = addAbortListener(signal, () => {
      clearTimeout(timer);
      reject(new Error("传输已中断"));
    });
  });
}
