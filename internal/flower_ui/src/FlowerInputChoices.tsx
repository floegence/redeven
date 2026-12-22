import type { JSX } from 'solid-js';
import { cn } from '@floegence/floe-webapp-core';
import { RadioGroup, RadioOption } from '@floegence/floe-webapp-core/ui';

import { FlowerKeyedList } from './FlowerKeyedList';
import type { FlowerInputRequestChoice, FlowerInputRequestQuestion } from './contracts/flowerSurfaceContracts';

export default function FlowerInputChoices(props: Readonly<{
  threadID: string;
  question: FlowerInputRequestQuestion;
  selectedChoiceID: string;
  disabled: boolean;
  onSelectChoice: (choice: FlowerInputRequestChoice, activation?: UIEvent) => void;
  focusFallback: () => void;
}>): JSX.Element {
  return (
    <RadioGroup
      class="flower-input-request-choice-grid"
      value={props.selectedChoiceID}
      disabled={props.disabled}
      aria-label={props.question.question}
      onKeyDown={(event) => {
        if (props.disabled || event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
        const target = event.target;
        if (!(target instanceof HTMLInputElement)) return;
        const choices = props.question.choices ?? [];
        const current = choices.findIndex(item => item.choice_id === target.value);
        if (current < 0) return;
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          if (!event.repeat) props.onSelectChoice(choices[current]!, event);
          return;
        }
        const offset = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1
          : event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 0;
        if (!offset) return;
        event.preventDefault();
        const next = (current + offset + choices.length) % choices.length;
        event.currentTarget.querySelectorAll<HTMLInputElement>('input[type="radio"]')[next]?.focus();
        props.onSelectChoice(choices[next]!);
      }}
    >
      <FlowerKeyedList scope={props.threadID} focusFallback={props.focusFallback} each={props.question.choices ?? []} identity={(choice) => choice.choice_id}>
        {(choice) => (
          <RadioOption
            value={choice().choice_id}
            onClick={event => props.onSelectChoice(choice(), event)}
            role="radio"
            label={choice().label}
            description={choice().description}
            class={cn(
              'flower-input-request-choice',
              !!choice().description?.trim() && 'flower-input-request-choice-described',
              props.selectedChoiceID === choice().choice_id && 'flower-input-request-choice-selected',
            )}
            aria-checked={props.selectedChoiceID === choice().choice_id}
            data-flower-input-answer-kind="choice"
          />
        )}
      </FlowerKeyedList>
    </RadioGroup>
  );
}
