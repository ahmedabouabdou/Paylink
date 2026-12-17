import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";

import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";
import { JwtAuthGuard } from "./jwt-auth.guard";
import { getJwtSecret } from "./jwt-secret";
import { BillerAdminGuard } from "../biller/guards/biller-admin.guard";

@Module({
  imports: [
    JwtModule.register({
      secret: getJwtSecret(),
      signOptions: {
        expiresIn: "1h",
      },
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtAuthGuard, BillerAdminGuard],
  exports: [AuthService, JwtAuthGuard, JwtModule],
})
export class AuthModule {}