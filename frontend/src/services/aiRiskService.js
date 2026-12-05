const AI_API_URL = "http://127.0.0.1:8002";

export async function predictBatchRisk(payload) {
  const response = await fetch(`${AI_API_URL}/predict-risk`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.detail || "Gagal terhubung ke AI Service");
  }

  return response.json();
}