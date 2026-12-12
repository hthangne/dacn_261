import { PartialType } from '@nestjs/swagger';
import { IsEnum, IsUUID, ValidateIf } from 'class-validator';
import { SeverityLevel } from '../enums/child.enum.js';
import { CreateChildProfileDto } from './create-child-profile.dto.js';

export class UpdateChildProfileDto extends PartialType(CreateChildProfileDto, {
  skipNullProperties: false,
}) {
  @ValidateIf((_object, value) => value !== undefined)
  @IsEnum(SeverityLevel)
  severityLevel?: SeverityLevel;
}

export class AssignDoctorDto {
  @ValidateIf((_object, value) => value !== null)
  @IsUUID()
  doctorId: string | null;
}
