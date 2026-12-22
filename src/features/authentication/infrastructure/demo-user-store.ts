import bcrypt from "bcryptjs";

export type DemoUser = {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  role: "PLAYER" | "ADMIN";
};

const users = new Map<string, DemoUser>();

export async function createDemoUser(name: string, email: string, password: string) {
  if (users.has(email)) return null;
  const user: DemoUser = {
    id: `demo-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    name,
    email,
    passwordHash: await bcrypt.hash(password, 12),
    role: "PLAYER",
  };
  users.set(email, user);
  return user;
}

export async function findDemoUser(email: string, password: string) {
  const user = users.get(email);
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) return null;
  return user;
}
