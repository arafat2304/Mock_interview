
const path = require("path");

require("dotenv").config({
  path: path.resolve(__dirname, "../.env")
});

const Groq = require("groq-sdk");
const Interview = require("../module/interview");

// ==========================================
// GROQ CONFIGURATION
// ==========================================

const groq = process.env.GROQ_API_KEY
  ? new Groq({
      apiKey: process.env.GROQ_API_KEY
    })
  : null;

const GROQ_MODEL =
  process.env.GROQ_MODEL || "openai/gpt-oss-120b";

// ==========================================
// GROQ AI GENERATOR
// ==========================================

const generateWithGroq = async (prompt) => {
  if (!groq) {
    throw new Error(
      "Groq API key missing. Check Backend/.env file."
    );
  }

  const completion = await groq.chat.completions.create({
    model: GROQ_MODEL,
    messages: [
      {
        role: "system",
        content: `
You are an expert technical interviewer and interview evaluator.
Follow all instructions carefully.
When JSON is requested, return valid JSON only.
Do not include markdown or extra explanations.
        `
      },
      {
        role: "user",
        content: prompt
      }
    ]
  });

  const text = completion.choices?.[0]?.message?.content;

  if (!text || !text.trim()) {
    throw new Error("Groq returned an empty response.");
  }

  return text;
};

// ==========================================
// JSON PARSER
// ==========================================

const parseAIResponse = (text) => {
  if (!text || typeof text !== "string") {
    throw new Error("AI response is empty.");
  }

  const cleanText = text
    .replace(/```json/gi, "")
    .replace(/```/g, "")
    .trim();

  const match = cleanText.match(/\{[\s\S]*\}/);

  if (!match) {
    throw new Error("Groq returned invalid JSON.");
  }

  try {
    return JSON.parse(match[0]);
  } catch (error) {
    throw new Error("Failed to parse Groq JSON response.");
  }
};

// ==========================================
// GENERATE INTERVIEW
// ==========================================

module.exports.generate = async (req, res) => {
  try {
    console.log("Generating interview using Groq...");

    const {
      type,
      role,
      experience,
      techStack,
      questionCount
    } = req.body.formData || {};

    const userId = req.user?._id;
    const count = Number(questionCount);

    if (
      !type ||
      !role ||
      experience === undefined ||
      experience === null ||
      !techStack ||
      !Number.isInteger(count) ||
      count < 1 ||
      count > 30 ||
      !userId
    ) {
      return res.status(400).json({
        success: false,
        error: "All fields are required."
      });
    }

    const prompt = `
You are an expert technical interviewer.

Generate interview questions using these details:

Job Role: ${role}
Experience: ${experience} years
Tech Stack: ${techStack}
Interview Type: ${type}
Question Count: ${count}

Generate exactly ${count} interview questions
and their corresponding ideal answers.

Return ONLY valid JSON in this format:

{
  "questions": [
    "Question 1",
    "Question 2"
  ],
  "answers": [
    "Answer 1",
    "Answer 2"
  ]
}

Rules:
1. Generate exactly ${count} questions.
2. Every question must have one corresponding answer.
3. Match the candidate's experience level.
4. Questions must be relevant to the job role.
5. Answers must be technically accurate.
6. Use simple and understandable language.
7. Avoid unnecessary special characters.
8. Do not include Markdown.
9. Return valid JSON only.
`;

    const aiText = await generateWithGroq(prompt);
    const data = parseAIResponse(aiText);

    const questions = data.questions;
    const aiAnswers = data.answers;

    if (
      !Array.isArray(questions) ||
      !Array.isArray(aiAnswers) ||
      questions.length !== count ||
      aiAnswers.length !== count ||
      !questions.every(q => typeof q === "string") ||
      !aiAnswers.every(a => typeof a === "string")
    ) {
      throw new Error(
        "Invalid questions or answers returned by Groq."
      );
    }

    const interview = new Interview({
      userId,
      role,
      level: experience,
      techStack,
      type,
      amount: count,
      questions,
      aiAnswers,
      createdAt: new Date(),
      finalized: false
    });

    await interview.save();

    console.log("Interview generated successfully using Groq.");

    return res.status(201).json({
      success: true,
      message: "Interview questions generated successfully.",
      questions,
      interviewId: interview._id,
      provider: "Groq"
    });

  } catch (error) {
    console.error("Generate Interview Error:", error);

    return res.status(500).json({
      success: false,
      error: error.message || "Failed to generate interview."
    });
  }
};

// ==========================================
// SAVE ANSWER
// ==========================================

module.exports.saved = async (req, res) => {
  try {
    const { userId, answer } = req.body;

    if (
      !userId ||
      answer === undefined ||
      answer === null
    ) {
      return res.status(400).json({
        success: false,
        error: "User ID and answer are required."
      });
    }

    const interview = await Interview.findOne({
      userId,
      finalized: false
    }).sort({
      createdAt: -1
    });

    if (!interview) {
      return res.status(404).json({
        success: false,
        error: "Interview not found."
      });
    }

    if (!Array.isArray(interview.answers)) {
      interview.answers = [];
    }

    interview.answers.push(answer);

    await interview.save();

    return res.status(200).json({
      success: true,
      message: "Answer saved successfully."
    });

  } catch (error) {
    console.error("Save Answer Error:", error);

    return res.status(500).json({
      success: false,
      error: error.message || "Failed to save answer."
    });
  }
};

// ==========================================
// EVALUATE INTERVIEW
// ==========================================

module.exports.evalution = async (req, res) => {
  try {
    const {
      userId,
      questions,
      answers,
      interviewId
    } = req.body;

    if (
      !interviewId ||
      !userId ||
      !Array.isArray(questions) ||
      !Array.isArray(answers) ||
      questions.length === 0 ||
      questions.length !== answers.length
    ) {
      return res.status(400).json({
        success: false,
        error: "Invalid evaluation input."
      });
    }

    const existingInterview = await Interview.findOne({
      _id: interviewId,
      userId
    });

    if (!existingInterview) {
      return res.status(404).json({
        success: false,
        error: "Interview not found."
      });
    }

    if (existingInterview.finalized) {
      return res.status(400).json({
        success: false,
        error: "This interview has already been evaluated."
      });
    }

    const prompt = `
You are an expert technical interview evaluator.

Evaluate the candidate's answers honestly and fairly.

Interview Questions and Candidate Answers:

${questions.map((question, index) => `
Question ${index + 1}: ${question}
Candidate Answer ${index + 1}: ${answers[index]}
`).join("\n")}

Evaluate each answer based on:
1. Clarity
2. Completeness
3. Relevance
4. Technical accuracy
5. Confidence

Give each answer a score from 0 to 10.
Calculate the overall score from 0 to 100.

Return ONLY valid JSON in this format:

{
  "overall_score": 85,
  "overall_feedback": "Good understanding, but needs more depth.",
  "questions": [
    {
      "question": "Question text",
      "answer": "Candidate answer",
      "score": 9,
      "feedback": "Short feedback"
    }
  ]
}

Rules:
1. Each question score must be between 0 and 10.
2. Overall score must be between 0 and 100.
3. Return exactly ${questions.length} question evaluations.
4. Include feedback for every question.
5. Evaluate technical accuracy carefully.
6. Do not award marks for incorrect information.
7. Give constructive improvement suggestions.
8. Return valid JSON only.
`;

    const aiText = await generateWithGroq(prompt);
    const evaluation = parseAIResponse(aiText);

    if (
      typeof evaluation.overall_score !== "number" ||
      !Number.isFinite(evaluation.overall_score) ||
      !Array.isArray(evaluation.questions) ||
      evaluation.questions.length !== questions.length
    ) {
      throw new Error(
        "Invalid evaluation returned by Groq."
      );
    }

    const questionFeedback = evaluation.questions.map(
      (item, index) => {
        const score = Number(item.score);

        return {
          question: item.question || questions[index],
          answer: item.answer || answers[index],

          score: Number.isFinite(score)
            ? Math.min(10, Math.max(0, score))
            : 0,

          feedback: item.feedback || ""
        };
      }
    );

    const updatedInterview = await Interview.findOneAndUpdate(
      {
        _id: interviewId,
        userId
      },
      {
        score: Math.min(
          100,
          Math.max(0, evaluation.overall_score)
        ),

        feedback: evaluation.overall_feedback || "",
        questionFeedback,
        finalized: true
      },
      {
        new: true,
        runValidators: true
      }
    );

    if (!updatedInterview) {
      return res.status(404).json({
        success: false,
        error: "Interview not found."
      });
    }

    console.log("Interview evaluated successfully using Groq.");

    return res.status(200).json({
      success: true,
      message: "Interview evaluation completed successfully.",
      provider: "Groq",
      interview: updatedInterview
    });

  } catch (error) {
    console.error("Evaluation Error:", error);

    return res.status(500).json({
      success: false,
      error: error.message || "Evaluation failed."
    });
  }
};

// ==========================================
// INTERVIEW HISTORY
// ==========================================

module.exports.history = async (req, res) => {
  try {
    const userId = req.query.userId;

    if (!userId) {
      return res.status(400).json({
        success: false,
        error: "User ID is required."
      });
    }

    const interviews = await Interview.find({
      userId
    }).sort({
      createdAt: -1
    });

    return res.status(200).json(interviews);

  } catch (error) {
    console.error("History Error:", error);

    return res.status(500).json({
      success: false,
      error: error.message || "Failed to fetch interview history."
    });
  }
};

// ==========================================
// GET SINGLE INTERVIEW
// ==========================================

module.exports.interview = async (req, res) => {
  try {
    const interview = await Interview.findById(req.params.id);

    if (!interview) {
      return res.status(404).json({
        success: false,
        error: "Interview not found."
      });
    }

    return res.status(200).json(interview);

  } catch (error) {
    console.error("Get Interview Error:", error);

    return res.status(500).json({
      success: false,
      error: error.message || "Failed to fetch interview."
    });
  }
};
