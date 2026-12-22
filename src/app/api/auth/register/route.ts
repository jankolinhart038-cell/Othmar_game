import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { registerUser } from "@/features/authentication/application/auth-service";
import { AppError } from "@/shared/errors/app-error";

export async function POST(request: Request) {
  try {
    const user = await registerUser(await request.json());
    return NextResponse.json({ user });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json({ message: "Please check the submitted fields." }, { status: 400 });
    }
    if (error instanceof AppError) {
      return NextResponse.json({ message: error.message }, { status: error.status });
    }
    console.error(error);
    return NextResponse.json({ message: "Account creation is temporarily unavailable." }, { status: 500 });
  }
}
