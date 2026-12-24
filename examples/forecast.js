// The forecast and integration cost are fictional. The versioned metadata is public.
const forecastExample = `{
  "decision": {
    "title": "Minimize files plus a hypothetical 20-point integration cost for the second package",
    "actions": ["ky@1.7.5", "node-fetch@3.3.2"],
    "states": [{"name":"Reported files"}],
    "priors": [{"name":"Points","probabilities":[1]}],
    "facts": [["ky@1.7.5","integration cost","0"], ["node-fetch@3.3.2","integration cost","20"]],
    "bounds": [{"predicate":"file count","min":1,"max":100}],
    "utility": [{"name":"Minus total cost","value":["-",0,["+",["value","$action","file count"],["value","$action","integration cost"]]]}]
  },
  "forecast": {
    "fields": [["ky@1.7.5","file count"],["node-fetch@3.3.2","file count"]],
    "cases": [
      {"probability":"1/4","values":[40,10]},
      {"probability":"1/2","values":[50,90]},
      {"probability":"1/4","values":[60,85]}
    ]
  }
}`;
if (typeof module !== 'undefined') {
  module.exports = forecastExample;
  if (require.main === module) console.log(forecastExample);
}
