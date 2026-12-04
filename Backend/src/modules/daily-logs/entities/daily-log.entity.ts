import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
  Unique,
} from 'typeorm';
import type { Relation } from 'typeorm';

import { ChildProfile } from '../../child-profiles/entities/child-profile.entity.js';
import { Parent } from '../../users/entities/parent.entity.js';
import { TreatmentPlan } from '../../treatment-plans/entities/treatment-plan.entity.js';

@Entity('daily_logs')
@Unique('UQ_daily_logs_child_date', ['childId', 'date'])
export class DailyLog {
  @PrimaryGeneratedColumn('uuid')
  logId: string;

  @Column({ type: 'date' })
  date: string;

  @Column({ type: 'boolean', default: false })
  isCompleted: boolean;

  @Column({ type: 'int', nullable: true })
  painLevel: number | null;

  @Column({ type: 'boolean', nullable: true })
  isCooperative: boolean | null;

  @Column({ type: 'text', nullable: true })
  parentNotes: string | null;

  @Column({ type: 'int', default: 0 })
  pointsEarned: number;

  @Column({ type: 'uuid' })
  childId: string;

  @ManyToOne(() => ChildProfile, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'childId' })
  child: Relation<ChildProfile>;

  @Column({ type: 'uuid' })
  parentId: string;

  @ManyToOne(() => Parent, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'parentId' })
  parent: Relation<Parent>;

  @Column({ type: 'uuid', nullable: true })
  planId: string | null;

  @ManyToOne(() => TreatmentPlan, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'planId',
    foreignKeyConstraintName: 'FK_daily_logs_treatment_plan',
  })
  plan: Relation<TreatmentPlan> | null;

  @CreateDateColumn()
  createdAt: Date;
}
