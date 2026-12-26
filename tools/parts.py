# Hand tags per plant, by 1-based layer index. kind: plant|mass|flower|leaf|stem|bud|seed|bg|wash|shade|ground|label|skip|specimen
# split=True -> also cut into connected pieces (pieces/<plant>/...)
TAGS = {
 'plants-01-dandelion': {1:'skip',2:'plant*',3:'plant',4:'wash',5:'plant',6:'wash',7:'plant',8:'wash',10:'shade',11:'plant',
   12:'wash',13:'plant',14:'shade',15:'wash',16:'wash',17:'plant',18:'plant*',19:'bg',20:'plant',21:'plant',22:'plant',
   23:'plant',24:'plant',25:'leaf*',26:'bud*',27:'flower*',28:'flower*'},
 'plants-02-purple-flowers': {1:'flower',2:'leaf',3:'flower',4:'shape',5:'bg',6:'bg',7:'stem',8:'plant',9:'plant',10:'plant',
   11:'plant',12:'shade',13:'mass',14:'mass',15:'mass',16:'mass'},
 'plants-03-yellow-flower': {1:'bg',2:'stem*',3:'leaf*',4:'flower*',5:'stem*',6:'plant*',7:'plant*',8:'plant*',9:'plant*',
   10:'mass',11:'mass',12:'mass',13:'plant',14:'plant',15:'plant',16:'plant',17:'shade',18:'plant',19:'plant',20:'plant',
   21:'plant',22:'plant*',23:'plant*',24:'plant*',25:'shade',26:'mass',27:'mass',28:'flower*',29:'bg'},
 # layer 11 = the uprooted specimen lying flat on the soil (scientific-illustration detail, not a growing plant; Pedro 05 Dec 2026): 'specimen', never a part
 'plants-04-white-flowers': {2:'plant*',4:'wash',5:'mass',6:'shade',7:'mass',8:'shade',9:'plant',10:'ground',11:'specimen',12:'label'},
}
