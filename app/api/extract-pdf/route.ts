import { NextRequest, NextResponse } from 'next/server';
import pdf from 'pdf-parse';

export const runtime = 'nodejs'; // مهم: pdf-parse يحتاج Node runtime مش Edge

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

    // التحقق من نوع الملف
    if (file.type !== 'application/pdf') {
      return NextResponse.json(
        { error: 'الملف يجب أن يكون PDF' },
        { status: 400 }
      );
    }

    // التحقق من الحجم (مثلاً 10MB كحد أقصى)
    const MAX_SIZE = 10 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      return NextResponse.json(
        { error: 'حجم الملف يتجاوز 10 ميجا' },
        { status: 400 }
      );
    }

    // تحويل الملف إلى Buffer
    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    // استخراج النص
    const data = await pdf(buffer);

    // التحقق من عدد الصفحات
    if (data.numpages > 10) {
      return NextResponse.json(
        { error: `الملف يحتوي على ${data.numpages} صفحة. الحد الأقصى 10 صفحات` },
        { status: 400 }
      );
    }

    // التحقق إن النص مش فاضي (يعني الـ PDF مش صور فقط)
    if (!data.text || data.text.trim().length < 50) {
      return NextResponse.json(
        { error: 'لم نتمكن من استخراج نص كافٍ من الملف. تأكد أن الـ PDF يحتوي على نص وليس صور فقط' },
        { status: 400 }
      );
    }

    return NextResponse.json({
      text: data.text,
      numPages: data.numpages,
    });
  } catch (error) {
    console.error('خطأ في استخراج PDF:', error);
    return NextResponse.json(
      { error: 'حدث خطأ أثناء معالجة الملف' },
      { status: 500 }
    );
  }
}