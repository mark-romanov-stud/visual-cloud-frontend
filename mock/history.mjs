// Exact owner-scoped History transport (backend 1053487). No status/date filter
// parameters, no synthetic result availability, cursor is the last run UUID.
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
const inputDiagnostics={INPUT_CSV_INVALID:'Input CSV is invalid',INPUT_IMAGE_INVALID:'Invalid or unsupported image',INPUT_COLUMN_MISSING:'Required column is missing',INPUT_NUMBER_INVALID:'Filter column must contain a finite decimal number',INPUT_COLUMN_CONFLICT:'Target column already exists',INPUT_UNAVAILABLE:'Attempt input is unavailable'}
const executorCodes=new Set(['EXECUTOR_JOB_REJECTED','EXECUTOR_JOB_TOO_LARGE','EXECUTOR_CONFIGURATION_ERROR','EXECUTOR_ENVIRONMENT_FAILED'])
function diagnostic(code) {
  if(Object.hasOwn(inputDiagnostics,code))return {category:'INPUT',code,safe_message:inputDiagnostics[code]}
  if(code==='OUTPUT_INVALID')return {category:'OUTPUT',code,safe_message:'Output file could not be accepted'}
  if(executorCodes.has(code))return {category:'EXECUTOR',code,safe_message:'The executor could not complete this operation.'}
  if(code==='NO_ELIGIBLE_RUNTIME'||code==='FORECAST_UNAVAILABLE')return {category:'SELECTION',code,safe_message:'No execution environment could be selected.'}
  return {category:'UNKNOWN',code:'RUN_FAILED',safe_message:'The run failed.'}
}
function historyRow(run) {
  const snapshot=run.history.at(-1), graph=snapshot.workflow.graph
  const outgoing=new Map(graph.edges.map(edge=>[edge.source_node_id,edge.target_node_id])), targets=new Set(outgoing.values())
  const steps=[];let current=graph.nodes.find(node=>!targets.has(node.id))
  while(current) {
    const detail=run.nodeDetail(current.id),state=snapshot.nodes.find(node=>node.node_id===current.id)
    const decision=detail?.decisions.at(-1), selected=decision?.candidates.find(candidate=>candidate.id===decision.selected_candidate_id)
    steps.push({node_id:current.id,operation:detail.operation.code,status:state.status,selected_environment:selected?.runtime_configuration.environment??null})
    current=graph.nodes.find(node=>node.id===outgoing.get(current.id))
  }
  const failed=steps.find(step=>step.status==='FAILED'),{id,workflow_version_id,priority,status,accepted_at,started_at,finished_at,error_code}=snapshot.run
  return {run_id:id,workflow_version_id,workflow_version:snapshot.workflow.version.version,priority,status,accepted_at,started_at,finished_at,steps,
    failure:status==='FAILED'?{node_id:failed?.node_id??null,operation:failed?.operation??null,...diagnostic(error_code)}:null}
}
export function createHistoryMock({runs,hasWorkflow,json,problem,unavailable}) {
  return function history(request,response,requestUrl,owner) {
    if(request.method!=='GET'||requestUrl.pathname!=='/api/v1/runs')return false
    const q=requestUrl.searchParams,workflowId=q.get('workflow_id'),cursor=q.get('cursor')
    const invalid=()=>{problem(response,400,'INVALID_REQUEST','Invalid run history query.');return true}
    if(!uuid.test(workflowId??'')||(cursor!==null&&!uuid.test(cursor)))return invalid()
    for(const [key,value] of q)if(!['workflow_id','cursor'].includes(key)||q.getAll(key).length!==1||!value)return invalid()
    if(!hasWorkflow(workflowId,owner)){unavailable(response);return true}
    const rows=[...runs.values()].filter(run=>run.owner===owner&&run.history.at(-1).workflow.id===workflowId).map(historyRow)
      .sort((a,b)=>b.accepted_at.localeCompare(a.accepted_at)||b.run_id.localeCompare(a.run_id))
    const start=cursor?rows.findIndex(row=>row.run_id===cursor)+1:0
    if(cursor&&!start)return invalid()
    const items=rows.slice(start,start+50)
    json(response,200,{items,next_cursor:start+items.length<rows.length?items.at(-1).run_id:null});return true
  }
}
