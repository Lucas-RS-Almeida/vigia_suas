import argon2 from "argon2";
import jwt from "jsonwebtoken";
import type { Passwords, Tokens } from "../../application/ports/security.js";

export class ArgonPasswords implements Passwords {
  hash(value: string) {
    return argon2.hash(value, { type: argon2.argon2id });
  }
  verify(hash: string, value: string) {
    return argon2.verify(hash, value);
  }
}
export class JwtTokens implements Tokens {
  constructor(private secret: string) {}
  sign(sessionId: string, userId: string, seconds: number) {
    return jwt.sign({ sid: sessionId }, this.secret, {
      subject: userId,
      expiresIn: seconds,
      issuer: "vigia-suas",
      audience: "vigia-web",
      algorithm: "HS256",
    });
  }
  verify(value: string) {
    const decoded = jwt.verify(value, this.secret, {
      algorithms: ["HS256"],
      issuer: "vigia-suas",
      audience: "vigia-web",
    });
    if (
      typeof decoded === "string" ||
      typeof decoded.sid !== "string" ||
      !decoded.sub
    )
      throw new Error("Token inválido.");
    return { sessionId: decoded.sid, userId: decoded.sub };
  }
}
