/**
 * A tiny, dependency-free metrics registry (Workstream H).
 *
 * The platform has no external metrics agent in its local/staging footprint, so
 * rather than vendor a heavy client we keep a small in-process registry that
 * renders the Prometheus text exposition format. A Prometheus server (or any
 * scraper) can pull `GET /metrics`; the same instruments also feed the in-app
 * alert board so the operator console and the scraper never disagree.
 *
 * Cardinality discipline: every metric must use a *bounded* label set. HTTP
 * routes are labelled with the route *pattern* (`/v1/bookings/:id`), never the
 * resolved path, so a parameterised URL cannot explode the series count.
 */

export type LabelValues = Record<string, string | number>;

function labelKey(labels: LabelValues = {}): string {
  const keys = Object.keys(labels).sort();
  return keys.map((k) => `${k}=${String(labels[k])}`).join("\u0000");
}

function escapeLabelValue(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/"/g, '\\"');
}

/** Render a `{a="b",c="d"}` label set, appending any extra labels. */
function renderLabels(labels: LabelValues, extra: Record<string, string> = {}): string {
  const entries: [string, string][] = Object.entries(labels).map(([k, v]) => [k, String(v)]);
  for (const [k, v] of Object.entries(extra)) entries.push([k, v]);
  if (entries.length === 0) return "";
  return `{${entries.map(([k, v]) => `${k}="${escapeLabelValue(v)}"`).join(",")}}`;
}

interface Series {
  labels: LabelValues;
  value: number;
}

/** A monotonically increasing counter. */
export class Counter {
  readonly kind = "counter" as const;
  private readonly series = new Map<string, Series>();

  constructor(
    readonly name: string,
    readonly help: string,
  ) {}

  inc(labels: LabelValues = {}, value = 1): void {
    const key = labelKey(labels);
    const existing = this.series.get(key);
    if (existing) existing.value += value;
    else this.series.set(key, { labels: { ...labels }, value });
  }

  get(labels: LabelValues = {}): number {
    return this.series.get(labelKey(labels))?.value ?? 0;
  }

  /** Sum across every label combination (used by the alert board). */
  total(): number {
    let sum = 0;
    for (const s of this.series.values()) sum += s.value;
    return sum;
  }

  rows(): Series[] {
    return [...this.series.values()];
  }
}

/** A value that can go up and down (queue depth, in-flight requests, …). */
export class Gauge {
  readonly kind = "gauge" as const;
  private readonly series = new Map<string, Series>();

  constructor(
    readonly name: string,
    readonly help: string,
  ) {}

  set(labels: LabelValues, value: number): void {
    this.series.set(labelKey(labels), { labels: { ...labels }, value });
  }

  inc(labels: LabelValues = {}, value = 1): void {
    const key = labelKey(labels);
    const existing = this.series.get(key);
    if (existing) existing.value += value;
    else this.series.set(key, { labels: { ...labels }, value });
  }

  dec(labels: LabelValues = {}, value = 1): void {
    this.inc(labels, -value);
  }

  get(labels: LabelValues = {}): number {
    return this.series.get(labelKey(labels))?.value ?? 0;
  }

  total(): number {
    let sum = 0;
    for (const s of this.series.values()) sum += s.value;
    return sum;
  }

  rows(): Series[] {
    return [...this.series.values()];
  }
}

interface HistogramSeries {
  labels: LabelValues;
  /** Cumulative count per bucket, aligned to `buckets`. */
  counts: number[];
  sum: number;
  count: number;
}

/** A cumulative histogram with fixed buckets, for latencies and sizes. */
export class Histogram {
  readonly kind = "histogram" as const;
  readonly buckets: number[];
  private readonly series = new Map<string, HistogramSeries>();

  constructor(
    readonly name: string,
    readonly help: string,
    buckets: number[],
  ) {
    this.buckets = [...buckets].sort((a, b) => a - b);
  }

  observe(labels: LabelValues, value: number): void {
    const key = labelKey(labels);
    let s = this.series.get(key);
    if (!s) {
      s = { labels: { ...labels }, counts: new Array(this.buckets.length).fill(0), sum: 0, count: 0 };
      this.series.set(key, s);
    }
    s.sum += value;
    s.count += 1;
    for (let i = 0; i < this.buckets.length; i++) {
      if (value <= this.buckets[i]!) s.counts[i] = (s.counts[i] ?? 0) + 1;
    }
  }

  rows(): HistogramSeries[] {
    return [...this.series.values()];
  }
}

export type Metric = Counter | Gauge | Histogram;

/** Holds the instruments and renders them in Prometheus text format. */
export class MetricsRegistry {
  private readonly metrics = new Map<string, Metric>();

  private register<T extends Metric>(metric: T): T {
    if (this.metrics.has(metric.name)) {
      throw new Error(`metric "${metric.name}" is already registered`);
    }
    this.metrics.set(metric.name, metric);
    return metric;
  }

  counter(name: string, help: string): Counter {
    return this.register(new Counter(name, help));
  }

  gauge(name: string, help: string): Gauge {
    return this.register(new Gauge(name, help));
  }

  histogram(name: string, help: string, buckets: number[]): Histogram {
    return this.register(new Histogram(name, help, buckets));
  }

  /** Render every instrument in the Prometheus text exposition format. */
  render(): string {
    const lines: string[] = [];
    for (const metric of this.metrics.values()) {
      lines.push(`# HELP ${metric.name} ${metric.help}`);
      lines.push(`# TYPE ${metric.name} ${metric.kind}`);
      if (metric instanceof Counter || metric instanceof Gauge) {
        for (const s of metric.rows()) lines.push(`${metric.name}${renderLabels(s.labels)} ${s.value}`);
      } else {
        for (const s of metric.rows()) {
          const base = s.counts.map(
            (count, i) => `${metric.name}_bucket${renderLabels(s.labels, { le: String(metric.buckets[i]!) })} ${count}`,
          );
          lines.push(...base);
          lines.push(`${metric.name}_bucket${renderLabels(s.labels, { le: "+Inf" })} ${s.count}`);
          lines.push(`${metric.name}_sum${renderLabels(s.labels)} ${s.sum}`);
          lines.push(`${metric.name}_count${renderLabels(s.labels)} ${s.count}`);
        }
      }
    }
    return lines.join("\n") + "\n";
  }
}
