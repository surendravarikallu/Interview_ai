import { evaluateAnswer } from "./evaluate";
import { storage } from "./storage";
import { recordCommunicationScore } from "./interview-metrics";

interface EvaluationTask {
  questionId: string;
  answer: string;
  questionText: string;
  interviewId?: string;
  retryCount: number;
  priority: number; // Higher is more urgent
  seq: number;
}

/** Feedback stored on an answer that could not be graded yet; its score stays null until a retry succeeds. */
export const EVALUATION_DELAYED_FEEDBACK =
  "AI evaluation is temporarily unavailable. This answer has not been graded yet and will be evaluated automatically.";

// ─── Constants ────────────────────────────────────────
const MAX_QUEUE_SIZE = 2000;
const MAX_RETRIES = 3;
// Regulated to 8 concurrent tasks per Node worker (32 across 4-worker PM2 cluster); overrideable via EVAL_QUEUE_CONCURRENCY
const CONCURRENT_LIMIT = Math.max(1, parseInt(process.env.EVAL_QUEUE_CONCURRENCY || "8", 10));
const STATUS_LOG_INTERVAL_MS = 10000;
const RETRY_BACKOFF_MS = 5000;

class EvaluationQueue {
  private heap: EvaluationTask[] = [];
  // Question ids queued, running or waiting on a retry timer in this worker
  private tracked = new Set<string>();
  private seqCounter = 0;
  private maxQueueSize = MAX_QUEUE_SIZE;
  private maxRetries = MAX_RETRIES;
  private concurrentLimit = CONCURRENT_LIMIT;
  private activeCount = 0;
  private processedTotal = 0;
  private retriedTotal = 0;
  private fallbackTotal = 0;
  private loadShedTotal = 0;
  private maxObservedDepth = 0;
  private statusInterval: ReturnType<typeof setInterval>;

  constructor() {
    // Periodically log queue status
    this.statusInterval = setInterval(() => {
      if (this.heap.length > 0 || this.activeCount > 0) {
        console.log(`[EvaluationQueue] Pending: ${this.heap.length}, Active: ${this.activeCount}`);
      }
    }, STATUS_LOG_INTERVAL_MS);
  }

  private higherPriority(a: EvaluationTask, b: EvaluationTask): boolean {
    if (a.priority !== b.priority) return a.priority > b.priority;
    return a.seq < b.seq; // FIFO within equal priority
  }

  private heapPush(task: EvaluationTask): void {
    const h = this.heap;
    h.push(task);
    let idx = h.length - 1;
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (this.higherPriority(h[idx], h[parent])) {
        const tmp = h[parent];
        h[parent] = h[idx];
        h[idx] = tmp;
        idx = parent;
      } else {
        break;
      }
    }
  }

  private heapPop(): EvaluationTask | undefined {
    const h = this.heap;
    if (h.length === 0) return undefined;
    const top = h[0];
    const last = h.pop()!;
    if (h.length > 0) {
      h[0] = last;
      let idx = 0;
      const len = h.length;
      while (true) {
        const left = (idx << 1) + 1;
        const right = left + 1;
        let best = idx;
        if (left < len && this.higherPriority(h[left], h[best])) best = left;
        if (right < len && this.higherPriority(h[right], h[best])) best = right;
        if (best === idx) break;
        const tmp = h[idx];
        h[idx] = h[best];
        h[best] = tmp;
        idx = best;
      }
    }
    return top;
  }

  /**
   * Add a new evaluation task to the queue in O(log N)
   */
  public async add(questionId: string, answer: string, questionText: string, interviewId?: string, priority = 1): Promise<boolean> {
    if (this.tracked.has(questionId)) return true;
    if (this.heap.length >= this.maxQueueSize) {
      this.loadShedTotal++;
      console.warn(`[EvaluationQueue] Load shedding: Queue full (${this.maxQueueSize}). Rejecting evaluation for ${questionId}`);

      // Fallback: update storage asynchronously without blocking caller
      void this.applyFallback(questionId, answer);
      return false;
    }

    this.tracked.add(questionId);
    this.heapPush({
      questionId,
      answer,
      questionText,
      interviewId,
      retryCount: 0,
      priority,
      seq: ++this.seqCounter,
    });

    if (this.heap.length > this.maxObservedDepth) {
      this.maxObservedDepth = this.heap.length;
    }

    this.drainQueue();
    return true;
  }

  private drainQueue(): void {
    while (this.activeCount < this.concurrentLimit && this.heap.length > 0) {
      const task = this.heapPop();
      if (!task) break;
      this.activeCount++;
      void this.runTask(task);
    }
  }

  private async runTask(task: EvaluationTask) {
    try {
      const evaluation = await evaluateAnswer(task.answer, task.questionText);

      if (evaluation) {
        await storage.updateInterviewQuestion(task.questionId, {
          score: evaluation.score,
          feedback: evaluation.feedback || "Good attempt.",
        });

        // Record real communication score for interview metrics
        if (task.interviewId && typeof evaluation.communicationScore === 'number') {
          recordCommunicationScore(task.interviewId, evaluation.communicationScore);
        }

        this.tracked.delete(task.questionId);
        this.processedTotal++;
      } else {
        throw new Error("Empty evaluation result");
      }
    } catch (error) {
      console.error(`[EvaluationQueue] Error evaluating question ${task.questionId}:`, error);

      if (task.retryCount < this.maxRetries) {
        task.retryCount++;
        this.retriedTotal++;

        // Re-enqueue with exponential backoff delay
        setTimeout(() => {
          this.heapPush(task);
          this.drainQueue();
        }, RETRY_BACKOFF_MS * task.retryCount);
      } else {
        console.error(`[EvaluationQueue] Max retries reached for ${task.questionId}. Applying fallback.`);
        this.tracked.delete(task.questionId);
        await this.applyFallback(task.questionId, task.answer);
      }
    } finally {
      this.activeCount--;
      this.drainQueue();
    }
  }

  private async applyFallback(questionId: string, answer: string) {
    this.fallbackTotal++;
    const trimmed = (answer || '').trim().toLowerCase();
    if (!trimmed || trimmed.includes("no answer recorded") || trimmed.includes("silence detected")) {
      try {
        await storage.updateInterviewQuestion(questionId, {
          score: 0,
          feedback: "No response was recorded for this question.",
        });
      } catch (err) {
        console.error(`[EvaluationQueue] Failed to apply fallback for ${questionId}:`, err);
      }
      return;
    }

    // Never guess a grade: mark it delayed so completion checks and the orphan sweeper re-queue it
    try {
      await storage.updateInterviewQuestion(questionId, {
        score: null,
        feedback: EVALUATION_DELAYED_FEEDBACK,
      });
    } catch (err) {
      console.error(`[EvaluationQueue] Failed to apply fallback for ${questionId}:`, err);
    }
  }

  public getQueueLength(): number {
    return this.heap.length;
  }

  public getStats() {
    return {
      pending: this.heap.length,
      active: this.activeCount,
      concurrentLimit: this.concurrentLimit,
      maxQueueSize: this.maxQueueSize,
      processedTotal: this.processedTotal,
      retriedTotal: this.retriedTotal,
      fallbackTotal: this.fallbackTotal,
      loadShedTotal: this.loadShedTotal,
      maxObservedDepth: this.maxObservedDepth,
    };
  }

  /**
   * Clean up resources on shutdown and briefly drain in-flight tasks
   */
  public shutdown() {
    if (this.statusInterval) {
      clearInterval(this.statusInterval);
    }
    if (this.heap.length > 0 || this.activeCount > 0) {
      console.warn(`[EvaluationQueue] Shutting down with ${this.heap.length} queued and ${this.activeCount} active tasks`);
    }
  }

  public async drain(timeoutMs = 8000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while ((this.activeCount > 0 || this.heap.length > 0) && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 150));
    }
    this.shutdown();
  }
}

export const evaluationQueue = new EvaluationQueue();
