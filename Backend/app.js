const dotenv = require("dotenv");
dotenv.config();
console.log("GROQ_API_KEY loaded:", !!process.env.GROQ_API_KEY);
console.log("GROQ_MODEL:", process.env.GROQ_MODEL);
const express = require("express");
const app = express();
const userRoute = require("./route/user");
const connectDB = require("./DB/DB");
const cors = require("cors");
const AIRoute = require("./route/AI");
const cookieParser = require("cookie-parser");
const axios = require("axios")


const PORT=5000;

connectDB();
app.use(cookieParser());
app.use(cors());
app.use(express.json());
app.use('/upload', express.static('upload'));

app.post("/tts",async (req,res)=>{
   try {
    const { text } = req.body;
    if (!text) return res.status(400).json({ error: "Text is required" });

    const apiKey = process.env.ELEVEN_LABS_API_KEY;

    if (!apiKey) return res.status(500).json({ error: "Missing ElevenLabs API key" });

    const voiceId = process.env.VOICE_ID; // Replace with your ElevenLabs voice ID

    const response = await axios.post(
      `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`,
      {
        text,
        model_id: "eleven_multilingual_v2",
        voice_settings: {
          stability: 0.5,
          similarity_boost: 0.75
        }
      },
      {
        headers: {
          "xi-api-key": apiKey,
          "Content-Type": "application/json",
          "Accept": "audio/mpeg"
        },
        responseType: "arraybuffer"
      }
    );

     const audioBase64 = Buffer.from(response.data).toString("base64");
    res.json({ audio: audioBase64 });
  } catch (error) {
     let errorDetails = error.message;

  if (error.response?.data) {
    const data = error.response.data;

    errorDetails = Buffer.isBuffer(data)
      ? data.toString("utf8")
      : data;
  }

    console.error("TTS Status:", error.response?.status);
    console.error("TTS Error:", errorDetails);
      res.status(500).json({
    error: "TTS generation failed",
    details: errorDetails
  });
  }
})

app.use("/user",userRoute);
app.use("/ai",AIRoute);




app.get("/",(req,res)=>{
    res.send("Backend is Running ")
})


app.listen(PORT,()=>{
    console.log(`Server running on http://localhost:${PORT}`);
})