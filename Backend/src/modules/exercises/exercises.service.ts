import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { isPostgresError } from '../../common/database-errors.js';
import type { CreateExerciseDto } from './dto/create-exercise.dto.js';
import type { UpdateExerciseDto } from './dto/update-exercise.dto.js';
import { Exercise } from './entities/exercise.entity.js';

@Injectable()
export class ExercisesService {
  constructor(
    @InjectRepository(Exercise)
    private readonly exercises: Repository<Exercise>,
  ) {}

  create(dto: CreateExerciseDto) {
    return this.exercises.save(
      this.exercises.create({
        ...dto,
        description: dto.description ?? null,
        videoUrl: dto.videoUrl ?? null,
      }),
    );
  }

  findAll() {
    return this.exercises.find({ order: { name: 'ASC', exerciseId: 'ASC' } });
  }

  async findOne(exerciseId: string) {
    const exercise = await this.exercises.findOneBy({ exerciseId });
    if (!exercise) throw new NotFoundException('Exercise not found');
    return exercise;
  }

  async update(exerciseId: string, dto: UpdateExerciseDto) {
    if (Object.values(dto).every((value) => value === undefined)) {
      throw new BadRequestException('Provide at least one field to update');
    }
    return this.exercises.manager.transaction(async (manager) => {
      const repository = manager.getRepository(Exercise);
      const exercise = await repository.findOne({
        where: { exerciseId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!exercise) throw new NotFoundException('Exercise not found');
      return repository.save(repository.merge(exercise, dto));
    });
  }

  async remove(exerciseId: string) {
    try {
      const result = await this.exercises.delete({ exerciseId });
      if (result.affected !== 1)
        throw new NotFoundException('Exercise not found');
    } catch (error) {
      if (isPostgresError(error, '23503')) {
        throw new ConflictException('Exercise is used by a treatment plan');
      }
      throw error;
    }
  }
}
