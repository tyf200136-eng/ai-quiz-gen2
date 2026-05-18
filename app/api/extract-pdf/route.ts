import { NextRequest, NextResponse } from 'next/server';
import { GoogleGenerativeAI } from '@google/generative-ai';

export const runtime = 'nodejs';

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY!);

export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();
    const file = formData.get('file') as File | null;

    if (!file) {
      return NextResponse.json(
        { error: 'لم يتم رفع أي ملف' },
        { status: 400 }
      );
    }

    if (file.type !== 'application/pdf') {
      return NextResponse.json(
        { error: 'الملف يجب أن يكون PDF' },
        { status: 400 }
      );
    }

    const MAX_SIZE = 10 * 1024 * 1024; // 10 MB
    if (file.size > MAX_SIZE) {
      return NextResponse.json(
        { error: 'حجم الملف يتجاوز 10 ميجا' },
        { status: 400 }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const base64Data = Buffer.from(arrayBuffer).toString('base64');

    const model = genAI.getGenerativeModel({ model: 'gemini-flash-latest' });

    const result = await model.generateContent([
      {
        inlineData: {
          data: base64Data,
          mimeType: 'application/pdf',
        },
      },
      {
        text: `استخرج كل النص من هذا الملف بدقة. القواعد:
1. اكتب النص العربي بشكل صحيح ومتصل (بدون تفريق الحروف).
2. حافظ على ترتيب الفقرات كما هو في الملف.
3. لا تضيف أي تعليقات أو ملاحظات من عندك.
4. إذا كان الملف يحتوي على أكثر من 10 صفحات، اكتب فقط كلمة: TOO_MANY_PAGES
5. اكتب النص الأصلي فقط، لا ملخص ولا تلخيص.`,
      },
    ]);

    const text = result.response.text().trim();

    if (text === 'TOO_MANY_PAGES') {
      return NextResponse.json(
        { error: 'الملف يحتوي على أكثر من 10 صفحات' },
        { status: 400 }
      );
    }

    if (!text || text.length < 50) {
      return NextResponse.json(
        { error: 'لم نتمكن من استخراج نص كافٍ من الملف' },
        { status: 400 }
      );
    }

    return NextResponse.json({
      text: text,
      numPages: 0,
    });
  } catch (error) {
    console.error('خطأ في استخراج PDF:', error);
    return NextResponse.json(
      { error: 'حدث خطأ أثناء معالجة الملف' },
      { status: 500 }
    );
  }
}