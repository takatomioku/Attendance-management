// 年休・代休・大腸検査の色分け。Tailwind は lib/ を走査しないため components/ に置く
import { LeaveKind } from '@/types';

export const LEAVE_CHIP_CLASS: Record<LeaveKind, string> = {
  annual: 'bg-md-primary-container text-md-on-primary-container',
  comp: 'bg-md-warning-container text-md-on-warning-container',
};
export const DUTY_CHIP_CLASS = 'bg-md-night-container text-md-on-night-container';
/** 休診と重なってしまった入力 */
export const CONFLICT_CHIP_CLASS = 'bg-md-error-container text-md-on-error-container';
