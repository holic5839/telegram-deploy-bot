// 모든 API 함수가 같이 쓰는 뼈대: 요청 로그, 허용 메서드 확인, 예상 못 한 오류 처리.
export function createHandler(name, { methods, handle }) {
  const tag = `[${name.toUpperCase()}]`;
  return async function handler(req, res) {
    console.log(`${tag} ${new Date().toISOString()} - ${req.method} /api/${name}`);

    if (!methods.includes(req.method)) {
      return res.status(405).json({ error: "Method not allowed" });
    }

    try {
      return await handle(req, res, { tag });
    } catch (error) {
      console.error(`${tag} Unhandled error:`, error.message);
      return res.status(500).json({ error: "Internal server error" });
    }
  };
}
