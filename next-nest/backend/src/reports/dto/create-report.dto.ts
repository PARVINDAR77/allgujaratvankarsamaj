import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsNotEmpty, IsOptional, IsString, MaxLength } from "class-validator";

export class CreateReportDto {
  @ApiPropertyOptional({
    description:
      "Optional profile ID being reported. Omit or pass GENERAL_FEEDBACK / CHILD_SAFETY_FEEDBACK for general in-app feedback or safety concerns.",
  })
  @IsOptional()
  @IsString()
  @MaxLength(191)
  targetProfileId?: string;

  @ApiProperty({ description: "The reason or category for the report / feedback" })
  @IsNotEmpty()
  @IsString()
  @MaxLength(300)
  reason: string;

  @ApiPropertyOptional({ description: "Additional details about the report or feedback" })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  details?: string;
}
