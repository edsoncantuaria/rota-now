import { useState } from 'react';

export type SendState = 'idle' | 'sending' | 'sent' | 'failed';

/** One print job at a time, with what to show while and after it goes. */
export function useSend(explain: (error: unknown) => string) {
  const [state, setState] = useState<SendState>('idle');
  const [problem, setProblem] = useState('');
  const send = async (job: () => Promise<unknown>) => {
    setState('sending');
    setProblem('');
    try {
      await job();
      setState('sent');
    } catch (error) {
      setProblem(explain(error));
      setState('failed');
    }
  };
  const reset = () => {
    setState('idle');
    setProblem('');
  };
  return { state, problem, send, reset };
}
