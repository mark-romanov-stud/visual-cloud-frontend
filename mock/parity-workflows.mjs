import { randomUUID } from 'node:crypto'
import { now, saveGraph, validateGraph } from './workflows.mjs'

const sorts = new Set(['created_desc', 'created_asc', 'name_asc', 'name_desc', 'steps_asc', 'steps_desc'])
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const validName = value => typeof value === 'string' && Array.from(value.trim()).length >= 1 && Array.from(value.trim()).length <= 120

function asRequest(graph) {
  return {
    nodes: graph.nodes.map(({id,...node})=>({...structuredClone(node),client_id:id})),
    edges: graph.edges.map(edge=>({source_client_id:edge.source_node_id,target_client_id:edge.target_node_id})),
  }
}
function ordered(graph) {
  const nodes=graph.nodes, outgoing=new Map(graph.edges.map(edge=>[edge.source_node_id,edge.target_node_id]))
  const targets=new Set(outgoing.values()), seen=new Set(), result=[]
  let current=nodes.find(node=>!targets.has(node.id))
  while(current&&!seen.has(current.id)) {seen.add(current.id);result.push(current);current=nodes.find(node=>node.id===outgoing.get(current.id))}
  return result.length===nodes.length?result:nodes
}

/** Modern catalogue routes over the same in-memory store as the actual local executor.
 * Nothing is loaded from or sent to staging; all seeded graphs are runnable in the advertised local codec. */
export function createParityWorkflows({workflows,versions,saves,fixtures,operations,owned,qualifiedId,json,problem,unavailable,bodyJson,versionSummary}) {
  const operationById=new Map(operations.map(operation=>[operation.id,operation]))
  function insert(owner, workflow, requestGraph) {
    const invalid=validateGraph(requestGraph,operations)
    if(invalid.length)throw Error('Invalid local seed graph: '+JSON.stringify(invalid))
    const saved=saveGraph(workflow,1,requestGraph)
    workflows.set(workflow.id,{owner,workflow,latest:saved})
    versions.set(saved.version.id,{owner,saved})
    return saved
  }
  function seed(owner) {
    const canonical=fixtures.save_response
    const original=structuredClone(canonical)
    original.workflow.is_pinned=true
    workflows.set(original.workflow.id,{owner,workflow:original.workflow,latest:original})
    versions.set(original.version.id,{owner,saved:original})
    const resize=operations.find(operation=>operation.code==='resize'&&operation.input_kind==='IMAGE')
    const exportImage=operations.find(operation=>operation.code==='export'&&operation.input_kind==='IMAGE')
    if(resize&&exportImage) {
      const created_at=new Date(Date.parse(canonical.workflow.created_at)-43_200_000).toISOString()
      insert(owner,{id:randomUUID(),name:'Image resize',is_pinned:false,created_at,archived_at:null},{
        nodes:[{client_id:'resize',operation_version_id:resize.id,title:resize.title,position_x:100,position_y:180,parameters:{max_width:800,max_height:600}},
          {client_id:'export',operation_version_id:exportImage.id,title:exportImage.title,position_x:340,position_y:180,parameters:{format:'PNG'}}],
        edges:[{source_client_id:'resize',target_client_id:'export'}],
      })
    }
    const seeds=[['Monthly revenue',true,false,['validate','filter','export']],['Customer cleanup',false,false,['validate','transform','export']],['Orders export',false,false,['validate','export']],['Archived workflow',false,true,['validate','transform','export']],['Archived price analysis',false,true,['validate','filter','export']]]
    for(const [index,[name,is_pinned,archived,codes]] of seeds.entries()) {
      const chain=canonical.graph.nodes.filter(node=>codes.includes(operationById.get(node.operation_version_id)?.code))
      const graph={nodes:chain,edges:chain.slice(1).map((node,index)=>({source_node_id:chain[index].id,target_node_id:node.id}))}
      const created_at=new Date(Date.parse(canonical.workflow.created_at)-(index+1)*86_400_000).toISOString()
      insert(owner,{id:randomUUID(),name,is_pinned,created_at,archived_at:archived?canonical.workflow.created_at:null},asRequest(graph))
    }
  }
  function card(item) {
    const nodes=item.latest?ordered(item.latest.graph):[]
    return {...item.workflow,latest_version:versionSummary(item.latest),input_kind:nodes.length?operationById.get(nodes[0].operation_version_id)?.input_kind??null:null,node_count:nodes.length,operation_codes:nodes.map(node=>operationById.get(node.operation_version_id)?.code??'unavailable')}
  }
  function list(requestUrl,response,owner) {
    const query=requestUrl.searchParams, archived=query.get('archived_only')==='true', pinned=query.get('pinned_only')==='true'
    const q=(query.get('q')??'').trim().toLowerCase(), sort=query.get('sort')??'created_desc'
    if(!sorts.has(sort)||q.length>120||archived&&pinned)return problem(response,400,'INVALID_REQUEST','Invalid workflow query.')
    const items=[...workflows.values()].filter(item=>item.owner===owner&&(archived?item.workflow.archived_at!==null:item.workflow.archived_at===null)&&(!pinned||item.workflow.is_pinned)&&item.workflow.name.toLowerCase().includes(q)).map(card)
    items.sort((a,b)=>{
      const dir=sort.endsWith('_desc')?-1:1
      const comparison=sort.startsWith('created')?a.created_at.localeCompare(b.created_at):sort.startsWith('name')?a.name.localeCompare(b.name):a.node_count-b.node_count
      return comparison*dir||a.id.localeCompare(b.id)
    })
    const cursor=query.get('cursor')
    const scope=[owner,archived,pinned,q,sort]
    let start=0
    if(cursor) {
      let decoded
      try{decoded=JSON.parse(Buffer.from(cursor,'base64url').toString('utf8'))}catch{/* invalid */}
      if(!Array.isArray(decoded)||decoded.length!==2||JSON.stringify(decoded[0])!==JSON.stringify(scope))return problem(response,400,'INVALID_REQUEST','Invalid workflow cursor.')
      const index=items.findIndex(item=>item.id===decoded[1]);if(index<0)return problem(response,400,'INVALID_REQUEST','Invalid workflow cursor.')
      start=index+1
    }
    const page=items.slice(start,start+50)
    const next_cursor=start+page.length<items.length?Buffer.from(JSON.stringify([scope,page.at(-1).id])).toString('base64url'):null
    return json(response,200,{items:page,next_cursor})
  }
  async function management(request,response,target,owner) {
    const match=target.match(/^\/workflows\/([^/]+)\/(pin|rename|archive|restore)$/)
    if(request.method!=='POST'||!match)return false
    const [,id,action]=match, item=owned(workflows,id,owner)
    if(!item){unavailable(response);return true}
    const body=await bodyJson(request,response);if(!body)return true
    const current=item.workflow
    if(action==='restore') {
      if(current.archived_at===null){problem(response,409,'INVALID_REQUEST','Workflow is already active.');return true}
      item.workflow={...current,archived_at:null,is_pinned:false}
    } else {
      if(current.archived_at!==null){unavailable(response);return true}
      if(action==='pin') {
        if(typeof body.is_pinned!=='boolean'){problem(response,400,'INVALID_REQUEST','Invalid pin state.');return true}
        item.workflow={...current,is_pinned:body.is_pinned}
        json(response,200,{id,is_pinned:item.workflow.is_pinned});return true
      }
      if(action==='rename') {
        if(!validName(body.name)){problem(response,400,'INVALID_REQUEST','Enter a workflow name of 1–120 characters.');return true}
        item.workflow={...current,name:body.name.trim()}
      } else item.workflow={...current,archived_at:now(),is_pinned:false}
    }
    json(response,200,item.workflow);return true
  }
  function copy(response,owner,body,signature,key) {
    if(!validName(body.name)||!uuid.test(body.source_version_id)){problem(response,400,'INVALID_REQUEST','Copy requires a valid name and source version.');return}
    const source=owned(versions,body.source_version_id,owner)
    const sourceWorkflow=source&&owned(workflows,source.saved.version.workflow_id,owner)
    if(!sourceWorkflow||sourceWorkflow.workflow.archived_at!==null)return unavailable(response)
    const workflow={id:randomUUID(),name:body.name.trim(),created_at:now(),is_pinned:false,archived_at:null}
    const result=insert(owner,workflow,asRequest(source.saved.graph))
    saves.set(qualifiedId(owner,key),{signature,result})
    return json(response,201,result)
  }
  return {seed,list,management,copy}
}
