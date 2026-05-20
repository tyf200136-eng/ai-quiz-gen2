import { GoogleGenerativeAI } from "@google/generative-ai";
import { NextRequest, NextResponse } from "next/server";

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || "");

// دالة retry تلقائي عند ازدحام السيرفر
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

      if (isLastAttempt || !isRetryable) {
        throw error;
      }

      const waitTime = delayMs * Math.pow(2, attempt);
      console.log(
        `⏳ محاولة ${attempt + 1} فشلت (${err.status}). إعادة المحاولة بعد ${waitTime}ms...`
      );
      await new Promise((resolve) => setTimeout(resolve, waitTime));
    }
  }
  throw new Error("Max retries reached");
}

export async function POST(request: NextRequest) {
  console.log("🔵 وصل الطلب للـ API");
  console.log("🔑 المفتاح موجود؟", !!process.env.GEMINI_API_KEY);

  try {
    const { notes } = await request.json();

    if (!notes || notes.trim().length < 100) {
      return NextResponse.json({ error: "النص قصير جداً" }, { status: 400 });
    }

    // قص النص لو طويل جداً (يكفي لتوليد 10 أسئلة جيدة)
    const MAX_CHARS = 30000;
    const truncatedNotes =
      notes.length > MAX_CHARS ? notes.substring(0, MAX_CHARS) : notes;

    if (notes.length > MAX_CHARS) {
      console.log(`✂️ تم قص النص من ${notes.length} إلى ${MAX_CHARS} حرف`);
    }

    const model = genAI.getGenerativeModel({
      model: "gemini-2.5-flash",
      generationConfig: {
        responseMimeType: "application/json",
      },
    });

    const prompt = `أنت معلم خبير. اقرأ المحتوى التالي وولّد اختباراً من 10 أسئلة اختيار من متعدد.

قواعد مهمة:
- ولّد 10 أسئلة بالضبط
- كل سؤال له 4 خيارات
- إجابة واحدة صحيحة فقط لكل سؤال
- الأسئلة مستندة فقط على المحتوى المُقدَّم
- استخدم نفس لغة المحتوى (عربي أو إنجليزي)
- نوّع بين أسئلة الفهم والتطبيق والتحليل
- اجعل الخيارات الخاطئة منطقية ومُقنعة
- لكل سؤال، اكتب شرحاً واضحاً لماذا الإجابة الصحيحة صحيحة

أرجع النتيجة بصيغة JSON بهذا الشكل تماماً:
{
  "questions": [
    {
      "question": "نص السؤال",
      "options": ["الخيار الأول", "الخيار الثاني", "الخيار الثالث", "الخيار الرابع"],
      "correctAnswer": 0,
      "explanation": "شرح لماذا الإجابة الصحيحة"
    }
  ]
}

ملاحظة: correctAnswer هو رقم من 0 إلى 3 يمثل فهرس الإجابة الصحيحة.

المحتوى:
"""
${truncatedNotes}
"""`;

    const result = await callWithRetry(() => model.generateContent(prompt));
    const responseText = result.response.text();
    const quizData = JSON.parse(responseText);

    if (!quizData.questions || !Array.isArray(quizData.questions)) {
      throw new Error("صيغة الاستجابة غير صحيحة");
    }

    return NextResponse.json(quizData);
  } catch (error: unknown) {
    console.error("❌ خطأ في توليد الاختبار:");
    console.error(error);

    const errorObj = error as { status?: number; message?: string };

    if (errorObj?.status === 503) {
      return NextResponse.json(
        {
          error:
            "سيرفرات Google مزدحمة حالياً. حاولنا 3 مرات بدون نجاح. الرجاء المحاولة بعد دقيقتين.",
        },
        { status: 503 }
      );
    }

    if (errorObj?.status === 429) {
      return NextResponse.json(
        { error: "تم تجاوز الحد المسموح. انتظري دقيقة وحاولي مرة أخرى." },
        { status: 429 }
      );
    }

    const errorMessage = errorObj?.message || "خطأ غير معروف";
    return NextResponse.json(
      { error: `حدث خطأ: ${errorMessage}` },
      { status: 500 }
    );
  }
}