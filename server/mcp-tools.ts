import { z } from "zod";
import { DELIVERABLE_KINDS, TICKET_STATUSES } from "../shared/events.ts";

type Flags = Record<string, string | number | string[] | undefined>;
type Definition = { name: string; description: string; inputSchema: z.ZodObject<any>; toArgs(input: unknown): string[] };
const dashboardField = z.string().optional().describe("Dashboard directory");
const str = (description?: string) => (description ? z.string().describe(description) : z.string());
const ticketId = str("Ticket id, such as T03");
const estimate = z.number().int().describe("Whole minutes");
const ticketStatus = z.enum(TICKET_STATUSES);
const make = <S extends z.ZodRawShape>(name: string, description: string, shape: S, command: string, map: (input: z.output<z.ZodObject<S>>) => [string[], Flags] = () => [[], {}]): Definition => {
  const inputSchema = z.object({ ...shape, dashboard: dashboardField }).strict();
  return { name, description, inputSchema, toArgs(input) {
    const value = inputSchema.parse(input) as z.output<z.ZodObject<S>> & { dashboard?: string };
    const [positionals, flags] = map(value);
    return [...command.split(" "), ...Object.entries({ ...flags, dashboard: value.dashboard }).flatMap(([k, v]) => v === undefined ? [] : (Array.isArray(v) ? v : [v]).map((x) => `--${k}=${x}`)), "--", ...positionals];
  } };
};
const noMap = (_: unknown): [string[], Flags] => [[], {}];
const tools: Definition[] = [
 make("progress_show", "Show the current progress dashboard.", {}, "show", noMap),
 make("progress_start", "Start a run with a title and optional item label.", { title: str(), subtitle: z.string().optional(), itemLabel: z.string().optional() }, "start", ({title,subtitle,itemLabel}) => [[title], {subtitle,"item-label":itemLabel}]),
 make("progress_ticket_add", "Add a ticket with estimate, status, stage, dependency, and source.", { title:str(), estimateMinutes:estimate, status:ticketStatus.optional(), stage:z.string().optional(), waitsFor:ticketId.optional(), source:str().optional() }, "ticket add", ({title,estimateMinutes,...f}) => [[title], {estimate:estimateMinutes,status:f.status,stage:f.stage,"waits-for":f.waitsFor,source:f.source}]),
 make("progress_ticket_claim", "Claim a ticket and optionally set its stage.", { id:ticketId, stage:z.string().optional() }, "ticket claim", ({id,stage}) => [[id], {stage}]),
 make("progress_ticket_update", "Update ticket status, stage, title, estimate, note, dependency, or source.", { id:ticketId,status:ticketStatus.optional(),stage:z.string().optional(),title:z.string().optional(),estimateMinutes:estimate.optional(),note:z.string().optional(),waitsFor:z.string().optional(),source:z.string().optional() }, "ticket update", ({id,estimateMinutes,...f}) => [[id], { ...f, estimate:estimateMinutes,"waits-for":f.waitsFor }]),
 make("progress_question_ask", "Ask a question with options, recommendation, context, files, and ticket.", { title:str(),question:str(),options:z.array(z.object({letter:str(),label:str(),consequence:str()}).strict()),recommend:str(),big:z.string().optional(),background:z.string().optional(),files:z.array(z.object({target:str(),label:z.string().optional()}).strict()).optional(),ticket:ticketId.optional() }, "question ask", ({title,question,options,recommend,big,background,files,ticket}) => [[title,question],{option:options.map(o=>`${o.letter}=${o.label} | ${o.consequence}`),recommend,big,background,file:files?.map(f=>f.label?`${f.target}=${f.label}`:f.target),ticket}]),
 make("progress_question_answer", "Record the answer to a question.", {id:str(),choice:str(),words:z.string().optional()}, "question answer", ({id,choice,words})=>[[id,choice],{words}]),
 make("progress_deliverable_add", "Add a deliverable with target, ticket, and kind.", {title:str(),target:str(),ticket:ticketId.optional(),kind:z.enum(DELIVERABLE_KINDS).optional()},"deliverable add",({title,target,ticket,kind})=>[[title,target],{ticket,kind}]),
 make("progress_activity_add", "Record a progress activity for a ticket.", {text:str(),ticket:ticketId.optional()},"activity add",({text,ticket})=>[[text],{ticket}]),
 make("progress_ticker", "Set the dashboard ticker message.", {text:str()},"ticker set",({text})=>[[text],{}]),
 make("progress_finish", "Finish the current run with a one line outcome.", {outcome:str()},"finish",({outcome})=>[[outcome],{}]),
 { name:"fishbone_progress", description:"Run an allowed fishbone Progress dashboard command. Pass command arguments as an array; help and version are available.", inputSchema:z.object({args:z.array(z.string()).min(1),dashboard:dashboardField}).strict(), toArgs(input) {
   const {args,dashboard}=this.inputSchema.parse(input) as {args:string[];dashboard?:string};
   const allowed = new Set(["show","start","ticket","question","deliverable","activity","ticker","finish","recap","help","--help","-h","version","--version"]);
   const command = args[0];
   if (!command || command.startsWith("-") || !allowed.has(command)) throw new Error("Command is not allowed");
   return [...args, ...(dashboard === undefined ? [] : [`--dashboard=${dashboard}`])];
 } },
];
export const progressTools: readonly Definition[] = tools;
