// Snow gate cameras. Pictures load straight from the people who run them and are never saved here.
// Traffic Scotland does not allow its camera pictures to be shown or linked to directly, so those are a link to its page.
var Gates = (function () {
  var SGC = 'https://www.snowgatecameras.co.uk/', PKC = 'https://localapps.pkc.gov.uk/RoadsCameraImages/Images/';
  var ROADS = [
    { road: 'A93', name: 'Glenshee to Braemar', cams: [
      { n: 'Braemar gate', d: 'Looking towards Glenshee ski centre', img: SGC + 'braemar/image.jpg', by: 0 },
      { n: 'Spittal of Glenshee gate', d: 'Looking towards the ski centre', img: SGC + 'glenshee/image00003.jpg', by: 0 },
      { n: 'Glenshee, looking north', d: 'Road between the Spittal and the ski centre. This camera\'s clock can show the wrong year', img: PKC + '8781_cam2.jpg', by: 1 },
      { n: 'Glenshee, looking south', d: 'Road between the Spittal and the ski centre', img: PKC + '8781_cam1.jpg', by: 1 }] },
    { road: 'A939', name: 'Cock Bridge to Tomintoul (the Lecht)', cams: [
      { n: 'Cock Bridge', d: 'At Corgarff, looking towards the Lecht', img: SGC + 'strathdon/image.jpg', by: 0 }] },
    { road: 'B974', name: "Cairn o' Mount", cams: [
      { n: 'Glen Dye', d: 'At Bridge of Dye, looking towards Fettercairn', img: SGC + 'glendye/image.jpg', by: 0 }] }];
  var BY = [{ n: 'Snow Gate Cameras', u: SGC }, { n: 'Perth & Kinross Council', u: 'https://www.pkc.gov.uk/trafficcameras' }];
  return { ROADS: ROADS, BY: BY };
})();
if (typeof module !== 'undefined') module.exports = Gates;
