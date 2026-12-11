// 요청 본문을 받은 그대로 읽어요 (Webhook 서명 검증용).
// @vercel/node는 본문을 미리 읽은 뒤 스트림을 다시 채워 두기 때문에 여기서 다시 읽을 수 있어요.
export function readRawBody(req, { timeoutMs = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    if (req.readableEnded) return resolve(Buffer.alloc(0));
    const chunks = [];
    const timer = setTimeout(
      () => reject(new Error("Timed out reading request body")),
      timeoutMs,
    );
    req.on("data", (chunk) =>
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)),
    );
    req.on("end", () => {
      clearTimeout(timer);
      resolve(Buffer.concat(chunks));
    });
    req.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}
