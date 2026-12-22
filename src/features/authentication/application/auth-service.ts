import bcrypt from "bcryptjs";
import { prisma } from "@/infrastructure/database/client";
import { assertSessionSecretConfigured, createSession, setSessionCookie } from "@/infrastructure/auth/session";
import { AppError } from "@/shared/errors/app-error";
import { loginSchema, registerSchema, type LoginInput, type RegisterInput } from "@/shared/validation/auth";
import { createDemoUser, findDemoUser } from "@/features/authentication/infrastructure/demo-user-store";

function usesDemoAuth() {
  return process.env.NODE_ENV !== "production"
    && (process.env.AUTH_MODE === "memory" || !process.env.DATABASE_URL);
}

export async function registerUser(input: RegisterInput) {
  const data = registerSchema.parse(input);
  assertSessionSecretConfigured();

  if (usesDemoAuth()) {
    const user = await createDemoUser(data.name, data.email, data.password);
    if (!user) throw new AppError("An account with this email already exists.", "EMAIL_EXISTS", 409);
    const token = await createSession({ sub: user.id, role: user.role, email: user.email, name: user.name });
    await setSessionCookie(token);
    return { id: user.id, name: user.name, email: user.email, role: user.role };
  }

  const existing = await prisma.user.findUnique({ where: { email: data.email } });
  if (existing) throw new AppError("An account with this email already exists.", "EMAIL_EXISTS", 409);

  const passwordHash = await bcrypt.hash(data.password, 12);
  const user = await prisma.user.create({
    data: { name: data.name, email: data.email, passwordHash },
  });
  const token = await createSession({ sub: user.id, role: user.role, email: user.email, name: user.name });
  await setSessionCookie(token);
  return { id: user.id, name: user.name, email: user.email, role: user.role };
}

export async function loginUser(input: LoginInput) {
  const data = loginSchema.parse(input);
  assertSessionSecretConfigured();

  if (usesDemoAuth()) {
    const user = await findDemoUser(data.email, data.password);
    if (!user) throw new AppError("Invalid email or password.", "INVALID_CREDENTIALS", 401);
    const token = await createSession({ sub: user.id, role: user.role, email: user.email, name: user.name });
    await setSessionCookie(token);
    return { id: user.id, name: user.name, email: user.email, role: user.role };
  }

  const user = await prisma.user.findUnique({ where: { email: data.email } });
  if (!user || !(await bcrypt.compare(data.password, user.passwordHash))) {
    throw new AppError("Invalid email or password.", "INVALID_CREDENTIALS", 401);
  }
  const token = await createSession({ sub: user.id, role: user.role, email: user.email, name: user.name });
  await setSessionCookie(token);
  return { id: user.id, name: user.name, email: user.email, role: user.role };
}
