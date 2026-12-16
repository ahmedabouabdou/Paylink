import { IsString, Matches } from "class-validator";
import { ApiProperty } from "@nestjs/swagger";

export class TopUpDto {
  @ApiProperty({
    description:
      "Wallet top-up amount in EGP, between 5.00 and 10000.00 with at most 2 decimal places",
    example: "250.00",
    pattern:
      "^(?:[5-9](?:\\.\\d{1,2})?|[1-9]\\d(?:\\.\\d{1,2})?|[1-9]\\d{2}(?:\\.\\d{1,2})?|[1-9]\\d{3}(?:\\.\\d{1,2})?|10000(?:\\.0{1,2})?)$",
  })
  @IsString()
  @Matches(
    /^(?:[5-9](?:\.\d{1,2})?|[1-9]\d(?:\.\d{1,2})?|[1-9]\d{2}(?:\.\d{1,2})?|[1-9]\d{3}(?:\.\d{1,2})?|10000(?:\.0{1,2})?)$/,
    {
      message:
        "Amount must be between 5.00 and 10000.00 EGP with at most 2 decimal places",
    },
  )
  amount!: string;
}
