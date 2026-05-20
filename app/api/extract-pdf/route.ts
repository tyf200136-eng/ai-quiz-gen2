import { NextRequest, NextResponse } from "next/server";
import { GoogleGenerativeAI } from "@google/generative-ai";

export const runtime = "nodejs";

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY!);

async function callWithRetry<T>(
  fn: () => Promise<T>,
  maxRetries = 3,
  delayMs = 2000
): Promise<T> {
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error: unknown) {
      const err = error as { status?: number };
      const isLastAttempt = attempt === maxRetries - 1;
      const isRetryable = err.status === 503 || err.status === 429;
      if (isLastAttempt || !isRetryable) throw error;
      const waitTime = delayMs * Math.pow(2, attempt);
      console.log(`⏳ محاولة ${attempt + 1} فشلت. إعادة بعد ${waitTime}ms...`);
      await new Promise((r) => setTimeout(r, waitTime));
    }
  }
  throw new Error("Max retries reached");
}

export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();
    const file = formData.get("file") as File | null;
    const mode = formData.get("mode") as string | null; // "extract" أو "quiz"

    if (!file) {
      return NextResponse.json({ error: "لم يتم رفع أي ملف" }, { status: 400 });
    }

    if (file.type !== "application/pdf") {
      return NextResponse.json({ error: "الملف يجب أن يكون PDF" }, { status: 400 });
    }

    const MAX_SIZE = 10 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      return NextResponse.json({ error: "حجم الملف يتجاوز 10 ميجا" }, { status: 400 });
    }

    const arrayBuffer = await file.arrayBuffer();
    const base64Data = Buffer.from(arrayBuffer).toString("base64");

    // إذا الوضع "quiz" نولد الأسئلة مباشرة من PDF
    if (mode === "quiz") {
      const model = genAI.getGenerativeModel({
        model: "gemini-2.5-flash",
        generationConfig: { responseMimeType: "application/json" },
      });

      const prompt = `أنت معلم خبير. اقرأ هذا الملف وولّد اختباراً من 10 أسئلة اختيار من متعدد بناءً على محتواه.

قواعد مهمة:
- ولّد 10 أسئلة بالضبط
- كل سؤال له 4 خيارات
- إجابة واحدة صحيحة فقط لكل سؤال
- استخدم نفس لغة المحتوى (عربي أو إنجليزي)
- نوّع بين أسئلة الفهم والتطبيق والتحليل
- اجعل الخيارات الخاطئة منطقية ومُقنعة
- لكل سؤال، اكتب شرحاً واضحاً
- إذا كان الملف يحتوي على أكثر من 10 صفحات، أرجع: {"error": "TOO_MANY_PAGES"}

أرجع النتيجة بصيغة JSON:
{
  "questions": [
    {
      "question": "نص السؤال",
      "options": ["خيار1", "خيار2", "خيار3", "خيار4"],
      "correctAnswer": 0,
      "explanation": "شرح الإجابة"
    }
  ]
}

correctAnswer رقم من 0 إلى 3.`;

      const result = await callWithRetry(() =>
        model.generateContent([
          { inlineData: { data: base64Data, mimeType: "application/pdf" } },
          { text: prompt },
        ])
      );

      const quizData = JSON.parse(result.response.text());

      if (quizData.error === "TOO_MANY_PAGES") {
        return NextResponse.json(
          { error: "الملف يحتوي على أكثر من 10 صفحات" },
          { status: 400 }
        );
      }

      return NextResponse.json(quizData);
    }

    // الوضع الافتراضي: استخراج النص فقط (للعرض في textarea)
    const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });

    const result = await callWithRetry(() =>
      model.generateContent([
        { inlineData: { data: base64Data, mimeType: "application/pdf" } },
        {
          text: `استخرج كل النص من هذا الملف بدقة. اكتب النص العربي متصلاً.
إذا كان الملف يحتوي على أكثر من 10 صفحات، اكتب فقط: TOO_MANY_PAGES`,
        },
      ])
    );

    const text = result.response.text().trim();

    if (text === "TOO_MANY_PAGES") {
      return NextResponse.json(
        { error: "الملف يحتوي على أكثر من 10 صفحات" },
        { status: 400 }
      );
    }

    if (!text || text.length < 50) {
      return NextResponse.json(
        { error: "لم نتمكن من استخراج نص كافٍ من الملف" },
        { status: 400 }
      );
    }

    return NextResponse.json({ text, numPages: 0 });
  } catch (error: unknown) {
    console.error("خطأ في معالجة PDF:", error);
    const err = error as { status?: number };
    if (err?.status === 503) {
      return NextResponse.json(
        { error: "سيرفرات Google مزدحمة. حاول بعد دقيقتين." },
        { status: 503 }
      );
    }
    return NextResponse.json({ error: "حدث خطأ" }, { status: 500 });
  }
}