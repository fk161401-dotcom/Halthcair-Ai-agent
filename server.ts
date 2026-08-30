import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import dotenv from "dotenv";
import { GoogleGenAI } from "@google/genai";

dotenv.config();

const app = express();
const PORT = 3000;

app.use(express.json());

// Initialize server-side Gemini AI client safely if API key exists
let aiClient: GoogleGenAI | null = null;
function getGeminiClient(): GoogleGenAI | null {
  if (!aiClient && process.env.GEMINI_API_KEY) {
    try {
      aiClient = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });
    } catch (e) {
      console.warn("Could not initialize Gemini SDK:", e);
    }
  }
  return aiClient;
}

// Health check endpoint
app.get("/api/health", (req, res) => {
  res.json({ status: "ok", app: "AI Patient Pre-Diagnosis Agent", time: new Date().toISOString() });
});

// AI Symptom Assessment Chat Route with Gemini integration or clinical fallback
app.post("/api/chat", async (req, res) => {
  try {
    const { message, history = [], currentStep = 1 } = req.body;
    if (!message) {
      return res.status(400).json({ error: "Message is required" });
    }

    const ai = getGeminiClient();
    if (ai) {
      try {
        const prompt = `You are the AI Health Assistant for "MediTriage AI", an AI patient pre-diagnosis and clinic triage agent.
Your objective: Help triage the patient's symptoms calmly, accurately, and professionally.
Never claim to give a definitive diagnosis. Always clarify that this is a preliminary triage assessment.

Classification Rules:
- CRITICAL: Chest pain, severe difficulty breathing, sudden paralysis/slurred speech, uncontrolled bleeding, loss of consciousness -> advise immediate 911 / ER.
- URGENT: High fever (102°F+), severe abdominal pain, worsening infections, potential fractures, rapid heart rate -> recommend appointment within 12-24 hours.
- MILD: Mild headache, common cold, slight cough, minor sprains, skin rash -> recommend routine appointment or monitoring.

Chat history:
${history.map((m: any) => `${m.sender.toUpperCase()}: ${m.text}`).join("\n")}
PATIENT: ${message}

Respond in structured JSON format with this schema:
{
  "reply": "string (conversational, empathetic, clear clinical guidance, maximum 3-4 sentences)",
  "triageLevel": "MILD" | "URGENT" | "CRITICAL",
  "riskScore": number (0 to 100),
  "primarySymptoms": ["string"],
  "recommendedDepartment": "string",
  "followUpSuggestions": ["string (3-4 quick response options for the user)"],
  "isFinalTriage": boolean
}`;

        const geminiRes = await ai.models.generateContent({
          model: "gemini-3.7-flash",
          contents: prompt,
          config: {
            responseMimeType: "application/json",
            systemInstruction: "You are an expert AI clinical triage assistant. Keep patient safety paramount. Always be concise, calm, and reassuring.",
          },
        });

        const rawText = geminiRes.text?.trim() || "{}";
        const parsed = JSON.parse(rawText);

        return res.json({
          reply: parsed.reply,
          triageUpdate: {
            level: parsed.triageLevel,
            riskScore: parsed.riskScore,
            primarySymptoms: parsed.primarySymptoms,
            recommendedDepartment: parsed.recommendedDepartment,
          },
          step: Math.min(4, (currentStep || 1) + 1),
          followUpSuggestions: parsed.followUpSuggestions || [],
          isFinalTriage: parsed.isFinalTriage || false,
        });
      } catch (geminiError) {
        console.warn("Gemini generation fallback triggered:", geminiError);
      }
    }

    // Default clinical heuristic response
    const lower = message.toLowerCase();
    let level: "MILD" | "URGENT" | "CRITICAL" = "MILD";
    let score = 25;
    let dept = "General Medicine";

    if (lower.includes("chest pain") || lower.includes("breath") || lower.includes("unconscious")) {
      level = "CRITICAL";
      score = 95;
      dept = "Emergency Department (911 / ER)";
    } else if (lower.includes("fever") || lower.includes("severe") || lower.includes("urgent")) {
      level = "URGENT";
      score = 70;
      dept = "Urgent Care & Triage";
    }

    res.json({
      reply: `Thank you for sharing your symptoms. I have recorded this in your preliminary triage report. We recommend evaluation under ${dept}.`,
      triageUpdate: {
        level,
        riskScore: score,
        primarySymptoms: [message.slice(0, 50)],
        recommendedDepartment: dept,
      },
      step: 3,
      followUpSuggestions: ["Book Priority Appointment", "Review Triage Details", "Ask a Question"],
      isFinalTriage: true,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || "Internal server error" });
  }
});

// Vite middleware & Production Serving
async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`[MediTriage AI] Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
