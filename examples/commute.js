// One editable model shared by the offline page and the CLI.
const commuteExample = `{
  "title": "Commute with a chance of rain",
  "actions": ["Bike", "Train", "Taxi"],
  "states": [
    {"name": "Dry", "facts": [["Bike","minutes","18"], ["Train","minutes","28"], ["Taxi","minutes","15"]]},
    {"name": "Rain", "facts": [["Bike","minutes","55"], ["Train","minutes","28"], ["Taxi","minutes","20"]]}
  ],
  "priors": [{"name": "Forecast", "probabilities": ["3/5","2/5"]}],
  "signals": [{
    "name": "Check radar", "cost": 1,
    "outcomes": ["Clear","Wet"], "likelihoods": [["9/10","1/10"],["1/5","4/5"]]
  }],
  "facts": [
    ["Bike","fare","0"], ["Train","fare","2"], ["Taxi","fare","12"],
    ["Bike","offers","cycling"], ["Train","offers","cycling",true], ["Taxi","offers","cycling",true]
  ],
  "rules": [{
    "if": [["?option","offers","cycling"],["you","likes","cycling"]],
    "then": ["?option","matches","you"]
  },{
    "if": [["?option","offers","cycling",true]],
    "then": ["?option","matches","you",true]
  },{
    "if": [["?option","offers","cycling"],["you","likes","cycling",true]],
    "then": ["?option","matches","you",true]
  }],
  "require": [{"name":"Within budget","test":["<=",["value","$action","fare"],["value","your budget","is"]]}],
  "utility": [
    {"name":"One point lost per minute","value":["-",0,["value","$action","minutes"]]},
    {"name":"One point lost per fare unit","value":["-",0,["value","$action","fare"]]},
    {"name":"Six points for a liked activity","value":["if",["holds","$action","matches","you"],6,0]}
  ]
}`;
if (typeof module !== 'undefined') {
  module.exports = commuteExample;
  if (require.main === module) console.log(commuteExample);
}
