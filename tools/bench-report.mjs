import {cpus,release} from 'node:os'
import {readFileSync} from 'node:fs'

// Shared metadata for host benchmarks. Physical display timing, headset
// CPU and real sensor cadence require separate device measurements.
export function report(benchmark,data){
  const {version}=JSON.parse(readFileSync(new URL('../package.json',import.meta.url)))
  return {format:1,benchmark,version,at:new Date().toISOString(),revision:process.env.GITHUB_SHA??null,
    node:process.version,platform:process.platform,release:release(),arch:process.arch,cpu:cpus()[0]?.model,
    ...data}
}
export function median(values){
  const sorted=values.slice().sort((a,b)=>a-b),middle=sorted.length>>1
  return sorted.length%2?sorted[middle]:(sorted[middle-1]+sorted[middle])/2
}
